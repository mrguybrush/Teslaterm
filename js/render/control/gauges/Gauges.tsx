import React from "react";
import {CoilID} from "../../../common/constants";
import {tr} from "../../../common/i18n";
import {getToRenderIPCPerCoil, MeterConfig, SetMeters} from "../../../common/IPCConstantsToRenderer";
import {isShownAsDial} from "../../../common/TelemetryVisibility";
import {TTComponent} from "../../TTComponent";
import {Gauge, GaugeProps} from "./Gauge";

export interface GaugesProps {
    coil: CoilID;
}

interface GaugeState {
    gauges: GaugeProps[];
}

// For values arriving before (or without) a description of their meter
function makePlaceholder(meterId: number): MeterConfig {
    return {max: 10, meterId, min: 0, name: tr('Meter {id}', {id: meterId}), scale: 1};
}

export class Gauges extends TTComponent<GaugesProps, GaugeState> {
    constructor(props: any) {
        super(props);
        this.state = {gauges: []};
    }

    public componentDidMount() {
        const coilChannels = getToRenderIPCPerCoil(this.props.coil);
        this.addIPCListener(coilChannels.meters.configure, (config: MeterConfig) => {
            this.setState((oldState) => {
                const newGauges: GaugeProps[] = [...oldState.gauges];
                newGauges[config.meterId] = {
                    config,
                    value: newGauges[config.meterId]?.value || 0,
                };
                return {gauges: newGauges};
            });
        });
        this.addIPCListener(coilChannels.meters.setValue, (update: SetMeters) => {
            this.setState((oldState) => {
                const newGauges: GaugeProps[] = [...oldState.gauges];
                for (const [id, value] of Object.entries(update.values)) {
                    newGauges[id] = {value, config: newGauges[id]?.config || makePlaceholder(Number(id))};
                }
                return {gauges: newGauges};
            });
        });
    }

    public render(): React.ReactNode {
        // Meter ids above this component's own slots leave gaps in the array (the UD3 numbers the
        // GDT panel's channels well past the dials), so entries can legitimately be missing.
        const shown = this.state.gauges.filter((p) => p !== undefined && isShownAsDial(p.config.name));
        if (shown.length === 0) {
            return <div className={'fx-meters'}><div className={'fx-empty'}>{tr('Waiting for meters')}</div></div>;
        }
        return <div className={'fx-meters'}>
            {shown.map((p, i) => <Gauge {...p} holdPeak={true} key={p.config.meterId ?? i}/>)}
        </div>;
    }
}
