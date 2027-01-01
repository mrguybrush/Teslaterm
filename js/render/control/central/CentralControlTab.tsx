import React from "react";
import {TextKey, tr} from "../../../common/i18n";
import {IPC_CONSTANTS_TO_MAIN} from "../../../common/IPCConstantsToMain";
import {ConnectionStatus} from "../../../common/IPCConstantsToRenderer";
import {TTConfig} from "../../../common/TTConfig";
import {SyncedUIConfig} from "../../../common/UIConfig";
import {processIPC} from "../../ipc/IPCProvider";
import {TTComponent} from "../../TTComponent";
import {CoilPhase, getCoilPhase} from "../CoilPhase";
import {CoilState} from "../MainScreen";
import {MenuBar} from "../menu/Menu";
import {MidiSourceSelect} from "../MidiSourceSelect";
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

export class CentralControlTab extends TTComponent<ControlTabProps, {}> {
    public componentDidMount() {
        processIPC.send(IPC_CONSTANTS_TO_MAIN.requestFullSync, undefined);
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
                    <main className={'fx-central'}>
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
                    </main>
                </div>
                <Toasts {...this.props.toasts}/>
            </div>
        );
    }
}
