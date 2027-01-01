import {CoilID} from "../../common/constants";
import {getToMainIPCPerCoil, IPC_CONSTANTS_TO_MAIN} from "../../common/IPCConstantsToMain";
import {IPC_CONSTANTS_TO_RENDERER} from "../../common/IPCConstantsToRenderer";
import {IPCListenerRef, processIPC} from "../ipc/IPCProvider";
import {findPreferredMidiInput, setPreferredMidiInput} from "./MidiInputPreference";
import {PianoMidiRouter} from "./PianoMidiInput";
import MIDIInput = WebMidi.MIDIInput;

// A fake "device" offered only while testing via the coil simulation feature (Settings ->
// "Simulate coils") - there is no real hardware/Web MIDI port behind it. Once selected it fires a
// slow, fixed note pulse on its own, so picking a different simulated device per coil tab is
// actually verifiable (via each coil's "MIDI notes received" meter) without owning any hardware.
class SimulatedMidiInput {
    public readonly name: string;
    public onmidimessage: ((msg: { data: Uint8Array }) => void) | undefined;
    private timer: ReturnType<typeof setInterval> | undefined;

    constructor(name: string) {
        this.name = name;
    }

    public start() {
        this.timer = setInterval(() => {
            this.onmidimessage?.({data: new Uint8Array([0x90, 60, 100])});
            setTimeout(() => this.onmidimessage?.({data: new Uint8Array([0x80, 60, 0])}), 200);
        }, 1000);
    }

    public stop() {
        clearInterval(this.timer);
        this.timer = undefined;
    }
}

// Real devices are identified by their Web MIDI id, simulated ones by this prefix and their name.
const SIMULATED_PREFIX = 'simulated:';

type SelectableInput = MIDIInput | SimulatedMidiInput;

const routings = new Map<CoilID, MidiInputRouting>();

/**
 * Plays one coil from the selected MIDI input. Independent of what is on screen, so the input keeps playing while the
 * piano is hidden, and the piano and the overview of all coils show the same selection.
 */
export class MidiInputRouting {
    /** Has to be paired with `release` */
    public static acquire(coil: CoilID): MidiInputRouting {
        let routing = routings.get(coil);
        if (!routing) {
            routing = new MidiInputRouting(coil);
            routings.set(coil, routing);
        }
        routing.numUsers++;
        return routing;
    }

    private readonly coil: CoilID;
    private readonly router: PianoMidiRouter;
    private readonly listeners = new Set<() => void>();
    private readonly simulatedListener: IPCListenerRef;
    private numUsers = 0;
    private access?: WebMidi.MIDIAccess;
    private current?: SelectableInput;
    private simulatedNames: string[] = [];
    // Set if this is the only coil: with multiple coils it would be ambiguous which of them the one device picked on
    // the connect screen should play on.
    private onlyCoil?: { midiEnabled: boolean };

    private constructor(coil: CoilID) {
        this.coil = coil;
        const channel = getToMainIPCPerCoil(coil).midiMessage;
        this.router = new PianoMidiRouter(coil, (data) => processIPC.send(channel, data));
        navigator.requestMIDIAccess().then((access) => {
            if (this.numUsers > 0) {
                this.access = access;
                access.onstatechange = () => this.onDevicesChanged();
                this.onDevicesChanged();
            }
        }).catch((e) => console.warn("Failed to get MIDI access:", e));
        // Global, not per-coil: every coil's dropdown offers every simulated device, so any of
        // them can be freely assigned to any coil - same as real MIDI devices already work.
        this.simulatedListener = processIPC.on(IPC_CONSTANTS_TO_RENDERER.simulatedMidiDevices, (names) => {
            this.simulatedNames = names;
            this.notify();
        });
        // Devices already registered before were broadcast before this listener existed to catch
        // them - ask for a fresh copy now that it's subscribed.
        processIPC.send(IPC_CONSTANTS_TO_MAIN.requestSimulatedMidiDevices, undefined);
    }

    public release() {
        this.numUsers--;
        if (this.numUsers === 0) {
            routings.delete(this.coil);
            processIPC.removeListener(this.simulatedListener);
            this.connectTo(undefined);
            if (this.access) {
                this.access.onstatechange = undefined;
            }
        }
    }

    public addListener(listener: () => void) {
        this.listeners.add(listener);
    }

    public removeListener(listener: () => void) {
        this.listeners.delete(listener);
    }

    /** Starts with the input picked on the connect screen */
    public setOnlyCoil(midiEnabled: boolean) {
        this.onlyCoil = {midiEnabled};
        this.onDevicesChanged();
    }

    public getOptions(): Array<{ name: string, value: string }> {
        const real = this.access ? [...this.access.inputs.values()] : [];
        return [
            ...this.simulatedNames.map((name) => ({name, value: SIMULATED_PREFIX + name})),
            ...real.map(({id, name}) => ({name, value: id})),
        ];
    }

    public getSelected(): string {
        if (this.current instanceof SimulatedMidiInput) {
            return SIMULATED_PREFIX + this.current.name;
        }
        return this.current ? this.current.id : '';
    }

    public select(value: string) {
        if (value.startsWith(SIMULATED_PREFIX)) {
            this.connectTo(new SimulatedMidiInput(value.substring(SIMULATED_PREFIX.length)));
        } else {
            const input = value ? this.access?.inputs.get(value) : undefined;
            this.connectTo(input);
            if (this.onlyCoil) {
                setPreferredMidiInput(input);
            }
            // With multiple coils another one may still be using its input
            if (input || this.onlyCoil) {
                processIPC.send(IPC_CONSTANTS_TO_MAIN.setMidiInputEnabled, input !== undefined);
            }
        }
        this.notify();
    }

    public silenceCoil() {
        this.router.silenceCoil();
    }

    // Also called when devices are plugged in later, but never replaces an already active input.
    private onDevicesChanged() {
        if (this.onlyCoil && this.access && !this.current) {
            this.connectTo(findPreferredMidiInput(this.access, this.onlyCoil.midiEnabled));
        }
        this.notify();
    }

    private notify() {
        this.listeners.forEach((listener) => listener());
    }

    private connectTo(newInput?: SelectableInput) {
        if (this.current) {
            this.current.onmidimessage = undefined;
            if (this.current instanceof SimulatedMidiInput) {
                this.current.stop();
            }
            this.silenceCoil();
        }
        this.current = newInput;
        if (newInput) {
            newInput.onmidimessage = (msg) => this.router.handle(msg.data);
            if (newInput instanceof SimulatedMidiInput) {
                newInput.start();
            }
        }
    }
}
