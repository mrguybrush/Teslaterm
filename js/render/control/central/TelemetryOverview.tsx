import React from "react";
import {Button} from "react-bootstrap";
import {Speedometer2 as SpeedometerIcon} from "react-bootstrap-icons";
import {tr} from "../../../common/i18n";
import {IPC_CONSTANTS_TO_MAIN} from "../../../common/IPCConstantsToMain";
import {IPC_CONSTANTS_TO_RENDERER} from "../../../common/IPCConstantsToRenderer";
import {processIPC} from "../../ipc/IPCProvider";
import {TTComponent} from "../../TTComponent";
import {getCoilPhase} from "../CoilPhase";
import {Gauge} from "../gauges/Gauge";
import {CoilState} from "../MainScreen";
import {TelemetrySelector} from "./TelemetrySelector";

export interface CentralTelemetryProps {
    coils: CoilState[];
}

interface GaugeData {
    max: number;
    min: number;
    value: number;
}

interface Row {
    name: string;
    values: GaugeData[];
}

interface CentralTelemetryState {
    rows: Row[];
    showingSelector: boolean;
    allAvailableTelemetry: string[];
}

export class TelemetryOverview extends TTComponent<CentralTelemetryProps, CentralTelemetryState> {
    constructor(props: CentralTelemetryProps) {
        super(props);
        this.state = {
            allAvailableTelemetry: [],
            rows: [],
            showingSelector: false,
        };
    }

    public componentDidMount() {
        this.addIPCListener(
            IPC_CONSTANTS_TO_RENDERER.centralTab.setCentralTelemetry,
            ([coil, values]) => this.setState((oldState) => {
                const newRows: Row[] = [];
                const coilColumn = this.props.coils.findIndex(c => c?.id === coil);
                // TODO
                if (coilColumn < 0) {
                    return;
                }
                values.forEach((value, i) => {
                    const values: GaugeData[] = [...(oldState.rows[i]?.values || [])];
                    while (values.length < this.props.coils.length) {
                        values.push(undefined);
                    }
                    if (value) {
                        values[coilColumn] = {max: value.max, min: value.min, value: value.value};
                    } else {
                        values[coilColumn] = undefined;
                    }
                    newRows.push({name: value?.valueName || oldState.rows[i]?.name || tr('Invalid'), values});
                });
                return {rows: newRows};
            }),
        );
        this.addIPCListener(
            IPC_CONSTANTS_TO_RENDERER.centralTab.informTelemetryNames,
            (names) => this.setState((oldState) => {
                const allNames = [...oldState.allAvailableTelemetry];
                for (const name of names) {
                    if (!allNames.includes(name)) {
                        allNames.push(name);
                    }
                }
                return {allAvailableTelemetry: allNames};
            }),
        );
        this.requestSync();
    }

    public render() {
        return <section className={'fx-card fx-overview'} aria-label={tr('Coils')}>
            <div className={'fx-overview-coils'}>
                {this.props.coils.map((coil, column) => this.renderCoil(coil, column))}
            </div>
            <Button variant={'secondary'} size={'sm'} onClick={() => this.openSelector()}>
                <SpeedometerIcon/> {tr('Choose telemetry')}
            </Button>
            <TelemetrySelector
                availableNames={this.state.allAvailableTelemetry}
                currentNames={this.state.rows.map((row) => row.name)}
                close={() => this.closeSelector()}
                shown={this.state.showingSelector}
            />
        </section>;
    }

    private renderCoil(coil: CoilState, column: number) {
        const phase = getCoilPhase(coil.connection, coil.ud);
        const values = this.state.rows.filter((row) => row.values[column]);
        return <article className={'fx-overview-coil'} key={coil.id}>
            <header>
                <span className={'fx-lamp ' + phase.key}/>
                <h3>{coil.name || tr('Unknown')}</h3>
                <span className={'fx-muted'}>{phase.word}</span>
            </header>
            {values.length === 0 && <p className={'fx-muted'}>{tr('No telemetry chosen, or none received yet.')}</p>}
            <div className={'fx-overview-dials'}>
                {values.map((row) => <Gauge
                    key={row.name}
                    value={row.values[column].value}
                    config={{
                        max: row.values[column].max,
                        meterId: 0,
                        min: row.values[column].min,
                        name: row.name,
                        scale: 1,
                    }}
                    holdPeak={true}
                />)}
            </div>
        </article>;
    }

    private openSelector() {
        this.setState(
            {
                allAvailableTelemetry: [],
                showingSelector: true,
            },
            () => processIPC.send(IPC_CONSTANTS_TO_MAIN.centralTab.requestTelemetryNames, undefined),
        );
    }

    private closeSelector() {
        this.setState({showingSelector: false});
        this.requestSync();
    }

    private requestSync() {
        this.setState(
            {rows: []},
            () => processIPC.send(IPC_CONSTANTS_TO_MAIN.centralTab.requestCentralTelemetrySync, undefined),
        );
    }
}
