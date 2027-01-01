import React from "react";
import {Form} from "react-bootstrap";
import {tr} from "../../common/i18n";
import {findPreferredMidiInput, setPreferredMidiInput} from "../control/MidiInputPreference";
import {TTComponent} from "../TTComponent";

export interface ConnectMidiSelectProps {
    enabled: boolean;
    setEnabled: (enabled: boolean) => any;
}

interface ConnectMidiSelectState {
    access?: WebMidi.MIDIAccess;
}

/** Lists the devices even while MIDI input is switched off; picking one switches it on. */
export class ConnectMidiSelect extends TTComponent<ConnectMidiSelectProps, ConnectMidiSelectState> {
    private mounted: boolean = false;

    constructor(props: ConnectMidiSelectProps) {
        super(props);
        this.state = {};
    }

    public componentDidMount() {
        this.mounted = true;
        // Chromium acquires all MIDI ports for this, there is no way to only look up their names
        navigator.requestMIDIAccess().then((access) => {
            if (this.mounted) {
                access.onstatechange = () => this.mounted && this.forceUpdate();
                this.setState({access});
            }
        }).catch((e) => console.warn("Failed to get MIDI access:", e));
    }

    public componentWillUnmount() {
        super.componentWillUnmount();
        this.mounted = false;
        if (this.state.access) {
            this.state.access.onstatechange = undefined;
        }
    }

    public render() {
        const {access} = this.state;
        const inputs = access
            ? [...access.inputs.values()].filter((input) => input.state !== 'disconnected')
            : [];
        const selected = access && findPreferredMidiInput(access, this.props.enabled);
        return <Form.Group className={'fx-form-row'} controlId={'connect-midi-input'}>
            <Form.Label>{tr('MIDI input')}</Form.Label>
            <Form.Select
                value={selected?.id || ''}
                disabled={inputs.length === 0}
                onChange={(ev) => {
                    const input = inputs.find(({id}) => id === ev.target.value);
                    setPreferredMidiInput(input);
                    this.props.setEnabled(input !== undefined);
                    this.forceUpdate();
                }}
            >
                <option value={''}>{inputs.length > 0 ? tr('None') : tr('No MIDI input found')}</option>
                {inputs.map((input) => <option key={input.id} value={input.id}>{input.name}</option>)}
            </Form.Select>
        </Form.Group>;
    }
}
