import React from "react";
import {Form} from "react-bootstrap";
import {findPreferredMidiInput, setPreferredMidiInput} from "../control/sliders/MidiInputPreference";
import {TTComponent} from "../TTComponent";

export interface ConnectMidiSelectProps {
    // Requesting MIDI access makes Chromium acquire all MIDI ports, so this must not happen unless
    // the user has allowed direct MIDI input.
    enabled: boolean;
}

interface ConnectMidiSelectState {
    access?: WebMidi.MIDIAccess;
}

export class ConnectMidiSelect extends TTComponent<ConnectMidiSelectProps, ConnectMidiSelectState> {
    private mounted: boolean = false;

    constructor(props: ConnectMidiSelectProps) {
        super(props);
        this.state = {};
    }

    public componentDidMount() {
        this.mounted = true;
        this.requestAccessIfEnabled();
    }

    public componentDidUpdate(prevProps: ConnectMidiSelectProps) {
        if (this.props.enabled && !prevProps.enabled) {
            this.requestAccessIfEnabled();
        }
    }

    public componentWillUnmount() {
        super.componentWillUnmount();
        this.mounted = false;
        if (this.state.access) {
            this.state.access.onstatechange = undefined;
        }
    }

    public render() {
        const access = this.props.enabled ? this.state.access : undefined;
        const inputs = access
            ? [...access.inputs.values()].filter((input) => input.state !== 'disconnected')
            : [];
        const selected = access && findPreferredMidiInput(access);
        const emptyText = (() => {
            if (!this.props.enabled) {
                return 'Off - tick "Allow direct MIDI input" to use';
            } else if (inputs.length === 0) {
                return 'No MIDI input found';
            } else {
                return 'None';
            }
        })();
        return <Form.Group className={'tt-connect-midi'} controlId={'connect-midi-input'}>
            <Form.Label>Choose MIDI input</Form.Label>
            <Form.Select
                value={selected?.id || ''}
                disabled={inputs.length === 0}
                onChange={(ev) => {
                    setPreferredMidiInput(inputs.find((input) => input.id === ev.target.value));
                    this.forceUpdate();
                }}
            >
                <option value={''}>{emptyText}</option>
                {inputs.map((input) => <option key={input.id} value={input.id}>{input.name}</option>)}
            </Form.Select>
        </Form.Group>;
    }

    private requestAccessIfEnabled() {
        if (!this.props.enabled || this.state.access) {
            return;
        }
        navigator.requestMIDIAccess().then((access) => {
            if (this.mounted) {
                access.onstatechange = () => this.mounted && this.forceUpdate();
                this.setState({access});
            }
        }).catch((e) => console.warn("Failed to get MIDI access:", e));
    }
}
