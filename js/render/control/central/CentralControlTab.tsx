import React from "react";
import {IPC_CONSTANTS_TO_MAIN} from "../../../common/IPCConstantsToMain";
import {ConnectionStatus} from "../../../common/IPCConstantsToRenderer";
import {TTConfig} from "../../../common/TTConfig";
import {SyncedUIConfig} from "../../../common/UIConfig";
import {processIPC} from "../../ipc/IPCProvider";
import {TTComponent} from "../../TTComponent";
import {CoilPhase, getCoilPhase} from "../CoilPhase";
import {CoilState} from "../MainScreen";
import {MenuBar} from "../menu/Menu";
import {MidiSourceSelect} from "../sliders/MidiSourceSelect";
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
    const describe = (key: CoilPhase['key'], verb: string) => {
        const count = phases.filter((phase) => phase.key === key).length;
        return count > 0 ? `${count} of ${total} ${verb}` : undefined;
    };
    const parts = {
        killed: describe('killed', 'killed'),
        live: describe('live', 'live'),
        energized: describe('energized', 'energized'),
        busy: describe('busy', 'connecting'),
        offline: describe('offline', 'offline'),
    };
    const key = (Object.keys(parts) as Array<keyof typeof parts>).find((k) => parts[k]) || 'standby';
    const word = key === 'standby' ? 'Standby' : phases.find((phase) => phase.key === key).word;
    const detail = Object.values(parts).filter((part) => part).join(', ');
    return {key, word, detail: detail || `All ${total} coils ready, bus off`};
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
                    title={`${this.props.coils.length} coils`}
                    phase={phase}
                    connectionStatus={ConnectionStatus.CONNECTED}
                    ttConfig={this.props.ttConfig}
                    level={{level: 'central-control'}}
                    returnToConnect={() => undefined}
                    darkMode={this.props.config.darkMode}
                    setDarkMode={this.props.setDarkMode}
                />
                <div className={'fx-body central'}>
                    <Sliders disabled={false} enableMIDI={false} phase={phase} level={{level: 'central-control'}}/>
                    <main className={'fx-central'}>
                        <TelemetryOverview coils={this.props.coils}/>
                        {this.props.config.advancedOptions.enableMIDIInput &&
                            <div className={'fx-card fx-central-midi'}>
                                {this.props.coils.map((coil) => <MidiSourceSelect
                                    coil={coil.id}
                                    label={`MIDI input for ${coil.name || `coil ${coil.id}`}`}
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
