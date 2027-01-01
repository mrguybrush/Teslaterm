import React from "react";
import {Form} from "react-bootstrap";
import {CoilID} from "../../../common/constants";
import {tr} from "../../../common/i18n";
import {getToMainIPCPerCoil, IPC_CONSTANTS_TO_MAIN} from "../../../common/IPCConstantsToMain";
import {IPC_CONSTANTS_TO_RENDERER} from "../../../common/IPCConstantsToRenderer";
import {processIPC} from "../../ipc/IPCProvider";
import {TTComponent} from "../../TTComponent";
import {makePianoMidiRouter} from "../PianoMidiInput";
import {findPreferredMidiInput, setPreferredMidiInput} from "./MidiInputPreference";
import MIDIInput = WebMidi.MIDIInput;

export interface MidiSelectProps {
    label: string;
    coil?: CoilID;
    // Start with the input picked on the connect screen. Only for single-coil connections: with
    // multiple coils it would be ambiguous which of them the one picked device should play on.
    usePreferredInput?: boolean;
}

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

interface MidiSelectState {
    access?: WebMidi.MIDIAccess;
    currentInput?: SelectableInput;
    simulatedDeviceNames: string[];
}

export class MidiSourceSelect extends TTComponent<MidiSelectProps, MidiSelectState> {
    // The same coil has one of these in the overview and one in its own tab
    private static numInstances = 0;
    private readonly instance = MidiSourceSelect.numInstances++;

    constructor(props) {
        super(props);
        this.state = {simulatedDeviceNames: []};
    }

    public componentDidMount() {
        this.setupMidiAccess()
            .catch((e) => console.warn("Failed to get MIDI access:", e));
        // Global, not per-coil: every coil's dropdown offers every simulated device, so any of
        // them can be freely assigned to any coil - same as real MIDI devices already work.
        this.addIPCListener(
            IPC_CONSTANTS_TO_RENDERER.simulatedMidiDevices,
            (simulatedDeviceNames) => this.setState({simulatedDeviceNames}),
        );
        // Devices already registered before this instance mounted were broadcast before this
        // listener existed to catch them - ask for a fresh copy now that it's subscribed.
        processIPC.send(IPC_CONSTANTS_TO_MAIN.requestSimulatedMidiDevices, undefined);
    }

    public render() {
        if (!this.state.access && this.state.simulatedDeviceNames.length === 0) {
            return <></>;
        }
        const current = this.state.currentInput;
        const inputs = this.state.access ? [...this.state.access.inputs.values()] : [];
        const value = (() => {
            if (current instanceof SimulatedMidiInput) {
                return SIMULATED_PREFIX + current.name;
            }
            return current ? current.id : '';
        })();
        const id = `midi-input-${this.instance}`;
        return <div className={'fx-rail-block fx-midi-input'}>
          <Form.Label htmlFor={id}>{this.props.label}</Form.Label>
          <Form.Select
            size={'sm'}
            id={id}
            value={value}
            onChange={(ev) => this.onSelected(ev.target.value)}
        >
            <option value={''}>{tr('None')}</option>
            {this.state.simulatedDeviceNames.map((name) => (
                <option value={SIMULATED_PREFIX + name} key={'simulated-' + name}>{name}</option>
            ))}
            {inputs.map((input) => <option value={input.id} key={input.id}>{input.name}</option>)}
          </Form.Select>
        </div>;
    }

    public componentWillUnmount() {
        super.componentWillUnmount();
        this.selectInput(this.state, undefined);
        if (this.state.access) {
            this.state.access.onstatechange = undefined;
        }
    }


    private async setupMidiAccess() {
        const access = await navigator.requestMIDIAccess();
        this.setState({access}, () => this.selectPreferredInput());
        access.onstatechange = () => {
            this.selectPreferredInput();
            this.forceUpdate();
        };
    }

    private onSelected(value: string) {
        if (value.startsWith(SIMULATED_PREFIX)) {
            const simulated = new SimulatedMidiInput(value.substring(SIMULATED_PREFIX.length));
            this.setState({currentInput: this.selectInput(this.state, simulated)});
        } else {
            const input = value ? this.state.access?.inputs.get(value) : undefined;
            this.rememberInput(input);
            this.setState({currentInput: this.selectInput(this.state, input)});
        }
    }

    private rememberInput(input?: MIDIInput) {
        if (this.props.usePreferredInput) {
            setPreferredMidiInput(input);
        }
    }

    // Also called when devices are plugged in later, but never replaces an already active input.
    private selectPreferredInput() {
        if (!this.props.usePreferredInput || !this.state.access || this.state.currentInput) {
            return;
        }
        const input = findPreferredMidiInput(this.state.access);
        if (input) {
            this.setState({currentInput: this.selectInput(this.state, input)});
        }
    }

    private selectInput(oldState: MidiSelectState, newInput?: SelectableInput): SelectableInput {
        if (oldState.currentInput) {
            oldState.currentInput.onmidimessage = undefined;
            if (oldState.currentInput instanceof SimulatedMidiInput) {
                oldState.currentInput.stop();
            }
        }
        if (newInput) {
            const channel = this.props.coil !== undefined
                ? getToMainIPCPerCoil(this.props.coil).midiMessage
                : IPC_CONSTANTS_TO_MAIN.midiMessage;
            const sendToCoil = (data: Uint8Array) => processIPC.send(channel, data);
            const handleData = this.props.coil !== undefined
                ? makePianoMidiRouter(this.props.coil, sendToCoil)
                : sendToCoil;
            newInput.onmidimessage = (msg) => handleData(msg.data);
            if (newInput instanceof SimulatedMidiInput) {
                newInput.start();
            }
        }
        return newInput;
    }
}
