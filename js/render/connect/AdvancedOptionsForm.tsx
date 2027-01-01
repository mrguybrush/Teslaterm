import React from "react";
import {Form} from "react-bootstrap";
import {tr} from "../../common/i18n";
import {
    AdvancedOptions,
    getMixerTypeName,
    MidiConfig,
    NetSidConfig,
    PHYSICAL_MIXER_TYPES,
    PhysicalMixerConfig,
    PhysicalMixerType
} from "../../common/Options";
import {resetPreferredMidiInput} from "../control/MidiInputPreference";
import {TTComponent} from "../TTComponent";
import {ConnectMidiSelect} from "./ConnectMidiSelect";
import {FormHelper} from "./FormHelper";

export interface AdvancedFormProps {
    currentOptions: AdvancedOptions;
    setOptions: (newOptions: Partial<AdvancedOptions>) => any;
    connecting: boolean;
    keyPrefix?: string;
    // With multiple coils, each one gets its own input once connected
    showMidiSelect: boolean;
    showMixer: boolean;
}

export class AdvancedOptionsForm extends TTComponent<AdvancedFormProps, {}> {
    private readonly helper: FormHelper;

    constructor(props: AdvancedFormProps) {
        super(props);
        this.helper = new FormHelper(this, props.keyPrefix || 'advanced');
    }

    public render() {
        return <div className={'fx-options'}>
            {this.buildMIDIInputConfig()}
            {this.buildNetSIDConfig()}
            {this.buildRTPMIDIConfig()}
            {this.props.showMixer && this.buildPhysicalMixerConfig()}
        </div>;
    }

    private buildMIDIInputConfig(): React.ReactNode {
        const enabled = this.props.currentOptions.enableMIDIInput;
        const setEnabled = (enableMIDIInput: boolean) => this.props.setOptions({enableMIDIInput});
        return <div>
            {this.helper.makeSwitch(
                tr('Allow direct MIDI input'),
                enabled,
                (newEnabled) => {
                    resetPreferredMidiInput();
                    setEnabled(newEnabled);
                },
                tr('Play the coil from a MIDI keyboard. Switches on by itself once a device is selected.'),
            )}
            {this.props.showMidiSelect && <ConnectMidiSelect enabled={enabled} setEnabled={setEnabled}/>}
        </div>;
    }

    private buildNetSIDConfig(): React.ReactNode {
        const current = this.props.currentOptions.netSidOptions;
        const setOption = (toSet: Partial<NetSidConfig>) => {
            this.props.setOptions({netSidOptions: {...current, ...toSet}});
        };
        return <div>
            {this.helper.makeSwitch(
                tr('NetSID'),
                current.enabled,
                (enabled) => setOption({enabled}),
                tr('Receive SID music over the network'),
            )}
            {current.enabled && this.helper.makeIntField(tr('NetSID port'), current.port, (port) => setOption({port}))}
        </div>;
    }

    private buildRTPMIDIConfig(): React.ReactNode {
        const current = this.props.currentOptions.midiOptions;
        const setOption = (toSet: Partial<MidiConfig>) => {
            this.props.setOptions({midiOptions: {...current, ...toSet}});
        };
        return <div>
            {this.helper.makeSwitch(
                tr('RTP-MIDI server'),
                current.runMidiServer,
                (runMidiServer) => setOption({runMidiServer}),
                tr('Let other devices on the network play the coil'),
            )}
            {current.runMidiServer && <>
                {this.helper.makeIntField(tr('RTP-MIDI port'), current.port, (port) => setOption({port}))}
                {this.helper.makeString(tr('Local name'), current.localName, (localName) => setOption({localName}))}
                {this.helper.makeString(tr('Bonjour name'), current.bonjourName, (bonjourName) => setOption({bonjourName}))}
            </>}
        </div>;
    }

    private buildPhysicalMixerConfig(): React.ReactNode {
        const current = this.props.currentOptions.mixerOptions;
        const setOption = (toSet: Partial<PhysicalMixerConfig>) => {
            this.props.setOptions({mixerOptions: {...current, ...toSet}});
        };
        return <div>
            {this.helper.makeRow(tr('Physical mixer'), <Form.Select
                aria-label={tr('Physical mixer')}
                value={current.type}
                onChange={(ev) => setOption({type: Number(ev.target.value) as PhysicalMixerType})}
            >
                {PHYSICAL_MIXER_TYPES.map((type) => <option value={type} key={type}>{getMixerTypeName(type)}</option>)}
            </Form.Select>)}
            {current.type === PhysicalMixerType.behringer_x_touch && <>
                {this.helper.makeString(tr('Mixer IP'), current.ip, (ip) => setOption({ip}))}
                {this.helper.makeIntField(tr('Mixer port'), current.port, (port) => setOption({port}))}
            </>}
        </div>;
    }
}
