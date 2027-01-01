import {MidiRecording, RecordedMidiEvent} from "../../common/MidiPlaylistTypes";

export const COUNT_IN_BEATS = 4;
const TICKS_PER_BEAT = 480;
// Playing the very first note slightly ahead of the beat is normal, so it must not get lost: notes
// starting up to this many beats before the end of the count-in are moved to the start instead.
const EARLY_START_BEATS = 0.5;

export interface RecorderCallbacks {
    /** Called on every beat; count is 1 to 4 during the count-in and undefined afterwards. */
    onBeat: (count: number | undefined, accent: boolean) => void;
}

interface RecordedNote {
    note: number;
    velocity?: number;
    startMs: number;
    endMs?: number;
}

/** Records notes relative to a fixed tempo, always preceded by a 4-beat count-in. */
export class PianoMidiRecorder {
    private readonly bpm: number;
    private readonly beatMs: number;
    private readonly beatsPerBar: number;
    private readonly callbacks: RecorderCallbacks;
    private readonly startTime: number;
    private readonly notes: RecordedNote[] = [];
    private readonly openNotes = new Map<number, RecordedNote>();
    private beatHandle?: ReturnType<typeof setTimeout>;

    constructor(bpm: number, beatsPerBar: number, callbacks: RecorderCallbacks) {
        this.bpm = bpm;
        this.beatMs = 60000 / bpm;
        this.beatsPerBar = beatsPerBar;
        this.callbacks = callbacks;
        this.startTime = performance.now() + COUNT_IN_BEATS * this.beatMs;
        this.beat(-COUNT_IN_BEATS);
    }

    public recordNote(note: number, on: boolean, velocity?: number) {
        const time = performance.now() - this.startTime;
        // Several voices can play the same note at once, but a MIDI channel can't: a retrigger
        // ends the previous one.
        const open = this.openNotes.get(note);
        if (open) {
            open.endMs = time;
            this.openNotes.delete(note);
        }
        if (on) {
            const newNote = {note, startMs: time, velocity};
            this.notes.push(newNote);
            this.openNotes.set(note, newNote);
        }
    }

    /** Time since the end of the count-in, 0 until then */
    public get elapsedSeconds(): number {
        return Math.max(0, performance.now() - this.startTime) / 1000;
    }

    public cancel() {
        clearTimeout(this.beatHandle);
    }

    /** Returns undefined if nothing was played. */
    public finish(name: string): MidiRecording | undefined {
        this.cancel();
        const now = performance.now() - this.startTime;
        const toTick = (ms: number) => Math.max(0, Math.round(ms / this.beatMs * TICKS_PER_BEAT));
        const events: RecordedMidiEvent[] = [];
        for (const {note, startMs, endMs, velocity} of this.notes) {
            if (now <= 0 || startMs < -EARLY_START_BEATS * this.beatMs) {
                continue;
            }
            const tick = toTick(startMs);
            events.push({note, tick, type: 'on', velocity});
            events.push({note, tick: Math.max(tick + 1, toTick(endMs ?? now)), type: 'off'});
        }
        if (events.length === 0) {
            return undefined;
        }
        // Off before on, so that a repeated note isn't ended by the end of its predecessor
        const order = (e: RecordedMidiEvent) => e.type === 'off' ? 0 : 1;
        events.sort((a, b) => (a.tick - b.tick) || (order(a) - order(b)));
        return {bpm: this.bpm, division: TICKS_PER_BEAT, events, name};
    }

    // Scheduled relative to the start time rather than the previous beat, so timer inaccuracies
    // don't add up over the length of a recording.
    private beat(index: number) {
        const count = index < 0 ? index + COUNT_IN_BEATS + 1 : undefined;
        const accent = index < 0 ? count === 1 : index % this.beatsPerBar === 0;
        this.callbacks.onBeat(count, accent);
        const nextTime = this.startTime + (index + 1) * this.beatMs;
        this.beatHandle = setTimeout(() => this.beat(index + 1), Math.max(0, nextTime - performance.now()));
    }
}
