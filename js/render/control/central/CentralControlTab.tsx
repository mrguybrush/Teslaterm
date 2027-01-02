import React from "react";
import {Film, Grid1x2Fill} from "react-bootstrap-icons";
import {TextKey, tr} from "../../../common/i18n";
import {IPC_CONSTANTS_TO_MAIN} from "../../../common/IPCConstantsToMain";
import {ConnectionStatus, getToRenderIPCPerCoil, ISliderState} from "../../../common/IPCConstantsToRenderer";
import {TTConfig} from "../../../common/TTConfig";
import {SyncedUIConfig} from "../../../common/UIConfig";
import {processIPC} from "../../ipc/IPCProvider";
import {TTComponent} from "../../TTComponent";
import {CoilPhase, getCoilPhase} from "../CoilPhase";
import {CoilState} from "../MainScreen";
import {MenuBar} from "../menu/Menu";
import {MidiSourceSelect} from "../MidiSourceSelect";
import {NoteCapture, PianoPanel} from "../PianoPanel";
import {ShowPanel} from "../show/ShowPanel";
import {Sliders} from "../sliders/Sliders";
import {Toasts, ToastsProps} from "../Toasts";
import {Mixer} from "./mixer/Mixer";
import {TelemetryOverview} from "./TelemetryOverview";

export interface ControlTabProps {
    ttConfig: TTConfig;
    config: SyncedUIConfig;
    coils: CoilState[];
    toasts: ToastsProps;
    setDarkMode: (newVal: boolean) => any;
    // The show only runs while it can be seen
    tabActive: boolean;
}

interface CentralControlState {
    view: 'overview' | 'show';
    // Records what is played on the piano into the show
    capture?: NoteCapture;
}

/** The state of all coils taken together. The most urgent one decides the word and colour. */
function getCombinedPhase(coils: CoilState[]): CoilPhase {
    const phases = coils.map((coil) => getCoilPhase(coil.connection, coil.ud));
    const total = coils.length;
    const describe = (key: CoilPhase['key'], text: TextKey) => {
        const count = phases.filter((phase) => phase.key === key).length;
        return count > 0 ? tr(text, {count, total}) : undefined;
    };
    const parts = {
        killed: describe('killed', '{count} of {total} killed'),
        live: describe('live', '{count} of {total} live'),
        energized: describe('energized', '{count} of {total} energized'),
        busy: describe('busy', '{count} of {total} connecting'),
        offline: describe('offline', '{count} of {total} offline'),
    };
    const key = (Object.keys(parts) as Array<keyof typeof parts>).find((k) => parts[k]) || 'standby';
    const word = key === 'standby' ? tr('Standby') : phases.find((phase) => phase.key === key).word;
    const detail = Object.values(parts).filter((part) => part).join(', ');
    return {key, word, detail: detail || tr('All {total} coils ready, bus off', {total})};
}

export class CentralControlTab extends TTComponent<ControlTabProps, CentralControlState> {
    // Of the first coil, whose limits the show editor uses
    private sliders?: ISliderState;

    constructor(props: ControlTabProps) {
        super(props);
        this.state = {view: 'overview'};
    }

    public componentDidMount() {
        if (this.props.coils.length > 0) {
            this.addIPCListener(
                getToRenderIPCPerCoil(this.props.coils[0].id).sliders.syncSettings,
                (sliders) => this.sliders = sliders,
            );
        }
        processIPC.send(IPC_CONSTANTS_TO_MAIN.requestFullSync, undefined);
    }

    private viewButton(view: CentralControlState['view'], icon: React.ReactNode, name: string) {
        return <button
            type={'button'}
            className={'fx-dock-tab'}
            aria-selected={this.state.view === view}
            onClick={() => this.setState({view})}
        >{icon} <span>{name}</span></button>;
    }

    private renderShow() {
        const {coils, config, tabActive} = this.props;
        const coil = coils[0].id;
        const disabled = coils.every((other) => other.connection !== ConnectionStatus.CONNECTED);
        const {capture} = this.state;
        return <div className={'fx-card fx-central-show'}>
            {tabActive && <ShowPanel
                coil={coil}
                coils={coils.map((other) => other.id)}
                powerSlot={'central'}
                disabled={disabled}
                getSliders={() => this.sliders}
                setCapture={(newCapture) => this.setState({capture: newCapture})}
            />}
            {/* Takes the notes while recording into the show */}
            <PianoPanel
                coil={coil}
                multicoil={true}
                midiEnabled={config.advancedOptions.enableMIDIInput}
                disabled={disabled}
                active={capture !== undefined}
                capture={capture}
                setActive={() => undefined}
                visible={false}
                autonomousPresets={config.autonomousPresets}
            />
        </div>;
    }

    public render() {
        const phase = getCombinedPhase(this.props.coils);
        return (
            <div className={'fx-coil'}>
                <MenuBar
                    title={tr('{count} coils', {count: this.props.coils.length})}
                    phase={phase}
                    connectionStatus={ConnectionStatus.CONNECTED}
                    ttConfig={this.props.ttConfig}
                    level={{level: 'central-control'}}
                    returnToConnect={() => undefined}
                    darkMode={this.props.config.darkMode}
                    setDarkMode={this.props.setDarkMode}
                />
                <div className={'fx-body central'}>
                    <Sliders disabled={false} phase={phase} level={{level: 'central-control'}}/>
                    <main className={'fx-central-area'}>
                        <div className={'fx-central-views'}>
                            {this.viewButton('overview', <Grid1x2Fill/>, tr('Overview'))}
                            {this.viewButton('show', <Film/>, tr('Show'))}
                        </div>
                        {this.state.view === 'overview' ? <div className={'fx-central'}>
                        <TelemetryOverview coils={this.props.coils}/>
                        {this.props.config.advancedOptions.enableMIDIInput &&
                            <div className={'fx-card fx-central-midi'}>
                                {this.props.coils.map((coil) => <MidiSourceSelect
                                    className={'fx-rail-block'}
                                    coil={coil.id}
                                    label={tr(
                                        'MIDI input for {name}',
                                        {name: coil.name || tr('Coil {id}', {id: coil.id})},
                                    )}
                                    key={coil.id}
                                />)}
                            </div>}
                        <Mixer
                            coils={this.props.coils}
                            ttConfig={this.props.ttConfig}
                            availablePrograms={this.props.config.midiPrograms}
                        />
                        </div> : this.renderShow()}
                    </main>
                </div>
                <Toasts {...this.props.toasts}/>
            </div>
        );
    }
}
