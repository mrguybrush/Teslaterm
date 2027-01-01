import {CoilID} from "../../common/constants";
import {SynthType} from "../../common/MediaTypes";
import {applyEq} from "../../common/MidiEqualizer";
import {midiNoteFrequency, MidiOntimeLimits, midiOntimeParameter} from "../../common/MidiOntime";
import {LowestNotes, MidiSong} from "../../common/MidiSong";
import {ShowOutput} from "../../common/ShowPlayer";
import {ShowBlock} from "../../common/ShowTypes";
import {CoilSettings, settingCommands} from "../connection/commands";
import {getOptionalUD3Connection} from "../connection/connection";
import {getFlightRecorder} from "../connection/flightrecorder/FlightRecorder";
import {getUD3State} from "../connection/telemetry/UD3State";
import {TerminalHandle} from "../connection/types/UD3Connection";
import {ipcs} from "../ipc/IPCProvider";
import {getEqState} from "../midi/CoilEqualizer";
import {kill_msg} from "../midi/midi";
import {visualizeMidi} from "../Visualizer";

// The UD3 handles commands and MIDI data separately. These are the times it gets to finish one before the other has to
// rely on it: the settings before the first note, and "tr stop" before switching to MIDI.
const SETTLE_MS = 60;
const TR_STOP_MS = 150;
const RETRY_MS = 15;
const MAX_RETRIES = 30;
const MAX_FRAME_BYTES = 180;

/**
 * Sends commands in exactly the order they were given, several in one frame. The send buffer towards the UD3 is small
 * and rejects frames when it is full. That must never lose a "tr stop", so those are repeated.
 */
class CommandQueue {
    private readonly coil: CoilID;
    private waiting: string[] = [];
    private sending = false;

    constructor(coil: CoilID) {
        this.coil = coil;
    }

    public send(commands: string[]) {
        this.waiting.push(...commands);
        if (!this.sending) {
            this.run().catch((err) => console.error("While sending show commands:", err));
        }
    }

    /** An ontime that was not sent yet is replaced by the new one. */
    public sendOntime(command: string) {
        if (this.waiting.length > 0 && this.waiting[this.waiting.length - 1].startsWith('set pw ')) {
            this.waiting.pop();
        }
        this.send([command]);
    }

    private async run() {
        this.sending = true;
        try {
            let retries = 0;
            // Nothing may wait between the last check of this condition and resetting "sending": a command added in
            // that time would stay in the queue.
            while (this.waiting.length > 0) {
                const connection = getOptionalUD3Connection(this.coil);
                if (!connection || retries > MAX_RETRIES) {
                    this.waiting = [];
                    break;
                }
                const batch = [];
                let size = 0;
                while (this.waiting.length > 0 && size + this.waiting[0].length < MAX_FRAME_BYTES) {
                    size += this.waiting[0].length + 1;
                    batch.push(this.waiting.shift());
                }
                try {
                    await connection.sendTelnet(Buffer.from(batch.join('\r') + '\r'), TerminalHandle.automatic);
                    retries = 0;
                } catch (e) {
                    this.waiting.unshift(...batch);
                    ++retries;
                    await new Promise((resolve) => setTimeout(resolve, RETRY_MS));
                }
            }
        } finally {
            this.sending = false;
        }
    }
}

/** Plays the blocks of a show on a coil. */
export class CoilShowOutput implements ShowOutput {
    private readonly coil: CoilID;
    private readonly commands: CommandQueue;
    private readonly limits: Omit<MidiOntimeLimits, 'maxOntime'>;
    private readonly settingsBefore: CoilSettings;
    private mode: 'off' | 'normal' | 'midi' = 'off';
    private sentSettings = false;
    private song?: MidiSong;
    // Only set while the ontime parameter is meant for MIDI
    private lowestNotes?: LowestNotes;
    private frequency = 440;
    private lastOntimeCommand?: string;
    private trStopTime = 0;
    private synthTimer?: ReturnType<typeof setTimeout>;
    private midiReadyTime = 0;
    private waitingMidi: number[][] = [];
    private readonly soundingNotes = new Map<number, number[]>();
    private readonly bentChannels = new Set<number>();

    constructor(coil: CoilID, limits: Omit<MidiOntimeLimits, 'maxOntime'>) {
        this.coil = coil;
        this.commands = new CommandQueue(coil);
        this.limits = limits;
        // Values from the sliders are sent with a delay. One that is still waiting would replace the first of the show.
        ipcs.sliders(coil).tick100();
        this.settingsBefore = ipcs.sliders(coil).getSettings();
        ipcs.sliders(coil).setOntimeHandler(() => this.sendOntime());
        if (getUD3State(coil).transientActive) {
            this.stopTR();
        }
    }

    public prepare(block: ShowBlock, song?: MidiSong) {
        if (block.type === 'midi') {
            this.switchToMidi(block, song, block.offset);
        } else {
            this.applySettings(block);
        }
    }

    public start(block: ShowBlock, song?: MidiSong, songPosition: number = 0) {
        if (block.type === 'midi') {
            if (this.mode !== 'midi' || this.song !== song) {
                this.switchToMidi(block, song, songPosition);
            } else {
                this.applySettings(block);
            }
            return;
        }
        clearTimeout(this.synthTimer);
        this.endNotes();
        this.applySettings(block);
        if (this.mode !== 'normal') {
            this.mode = 'normal';
            getOptionalUD3Connection(this.coil)?.clearLastSynth();
            getFlightRecorder(this.coil).setTransientActive(true);
            this.commands.send(['tr start']);
        }
    }

    public update(block: ShowBlock) {
        this.applySettings(block);
    }

    public midi(data: number[]) {
        this.waitingMidi.push(data);
        this.sendWaitingMidi();
    }

    public tick(songPosition: number) {
        this.updateFrequency(songPosition);
        this.sendWaitingMidi();
    }

    public stop(next?: ShowBlock, nextSong?: MidiSong) {
        this.endNotes();
        if (next?.type === 'midi') {
            // Ends normal operation as well. An additional "tr stop" could arrive late and switch off MIDI again.
            this.switchToMidi(next, nextSong, next.offset);
        } else if (this.mode === 'normal' && !next) {
            this.stopTR();
        } else if (this.mode === 'midi') {
            this.mode = 'off';
        }
    }

    /** Has to be called at the end of the show. Afterwards the sliders have their previous values again. */
    public close() {
        clearTimeout(this.synthTimer);
        this.endNotes();
        if (this.mode === 'normal') {
            this.stopTR();
        }
        this.mode = 'off';
        this.lowestNotes = undefined;
        const sliders = ipcs.sliders(this.coil);
        // Not there any more if the connection was closed
        if (sliders) {
            sliders.setOntimeHandler(undefined);
            sliders.showSettings(this.settingsBefore);
            this.commands.send(settingCommands({...this.settingsBefore, ontime: sliders.ontime}));
        }
    }

    private stopTR() {
        this.mode = 'off';
        this.trStopTime = Date.now();
        getOptionalUD3Connection(this.coil)?.clearLastSynth();
        getFlightRecorder(this.coil).setTransientActive(false);
        this.commands.send(['tr stop']);
    }

    private switchToMidi(block: ShowBlock, song: MidiSong, songPosition: number) {
        const delay = Math.max(0, this.trStopTime + TR_STOP_MS - Date.now());
        if (this.mode === 'normal') {
            getFlightRecorder(this.coil).setTransientActive(false);
        }
        this.mode = 'midi';
        clearTimeout(this.synthTimer);
        if (delay > 0) {
            this.synthTimer = setTimeout(() => this.selectMidiSynth(), delay);
        } else {
            this.selectMidiSynth();
        }
        this.midiReadyTime = Date.now() + delay + SETTLE_MS;
        this.song = song;
        this.lowestNotes = new LowestNotes(song);
        this.frequency = midiNoteFrequency(this.lowestNotes.at(songPosition) ?? 69);
        this.applySettings(block);
    }

    // Also resets volumes and programs which an earlier file may have left behind
    private selectMidiSynth() {
        getOptionalUD3Connection(this.coil)?.setSynth(SynthType.MIDI, false)
            .catch((err) => console.error("While switching to MIDI:", err));
    }

    private applySettings(block: ShowBlock) {
        const sliders = ipcs.sliders(this.coil);
        const before = sliders.getSettings();
        const settings: CoilSettings = {
            ...before,
            ontime: Math.min(block.ontime, sliders.maxOntime),
            volumeFraction: block.volume,
        };
        if (block.type === 'normal') {
            this.lowestNotes = undefined;
            settings.bps = Math.min(block.bps, sliders.maxBPS);
            settings.burstOfftime = block.burstOff;
            settings.burstOntime = block.burstOn;
        }
        sliders.showSettings(settings);
        const changed: Partial<CoilSettings> = {};
        for (const key of ['bps', 'burstOfftime', 'burstOntime', 'volumeFraction'] as const) {
            if (!this.sentSettings || settings[key] !== before[key]) {
                changed[key] = settings[key];
            }
        }
        this.sentSettings = true;
        // The coil runs through the steps in between as well. In this order none of them is stronger than both the
        // old and the new values.
        const ontimeFirst = settings.ontime < before.ontime;
        if (ontimeFirst) {
            this.sendOntime(true);
        }
        this.commands.send(settingCommands(changed));
        if (!ontimeFirst) {
            this.sendOntime(true);
        }
    }

    private updateFrequency(songPosition: number) {
        const note = this.lowestNotes?.at(songPosition);
        if (note !== undefined) {
            this.frequency = midiNoteFrequency(note);
            this.sendOntime(true);
        }
    }

    private sendOntime(onlyIfChanged: boolean = false) {
        const {maxOntime, ontime} = ipcs.sliders(this.coil);
        const value = this.lowestNotes ?
            midiOntimeParameter(ontime, this.frequency, {...this.limits, maxOntime}) :
            ontime;
        const [command] = settingCommands({ontime: value});
        if (!onlyIfChanged || command !== this.lastOntimeCommand) {
            this.lastOntimeCommand = command;
            this.commands.sendOntime(command);
        }
    }

    private sendWaitingMidi() {
        if (this.waitingMidi.length > 0 && Date.now() >= this.midiReadyTime) {
            this.waitingMidi.forEach((data) => this.sendMidi(data));
            this.waitingMidi = [];
        }
    }

    private sendMidi(data: number[]) {
        const kind = data[0] >> 4;
        const key = (data[0] & 0xf) * 128 + data[1];
        if (kind === 0x9 && data[2] > 0) {
            this.soundingNotes.set(key, data);
        } else if (kind === 0x8 || kind === 0x9) {
            this.soundingNotes.delete(key);
        } else if (kind === 0xe) {
            this.bentChannels.add(data[0] & 0xf);
        }
        getFlightRecorder(this.coil).notifyActivity();
        const adjusted = applyEq(getEqState(this.coil), data);
        visualizeMidi(this.coil, adjusted);
        getOptionalUD3Connection(this.coil)?.sendMidi(Buffer.from(adjusted))
            .catch((err) => console.error("While playing MIDI in a show:", err));
    }

    private endNotes() {
        this.waitingMidi = [];
        if (this.mode === 'midi') {
            for (const [status, note] of [...this.soundingNotes.values()]) {
                this.sendMidi([0x80 | (status & 0xf), note, 0]);
            }
            // Otherwise whatever comes next would be out of tune
            for (const channel of [...this.bentChannels]) {
                this.sendMidi([0xe0 | channel, 0, 0x40]);
            }
            this.bentChannels.clear();
            this.sendMidi([...kill_msg]);
        }
        this.soundingNotes.clear();
    }
}
