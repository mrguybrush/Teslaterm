import React from "react";
import {tr} from "../../../common/i18n";
import {formatReading} from "../gauges/Gauge";
import {OscilloscopeTrace} from "./Trace";

export interface ScopeChannelsProps {
    traces: OscilloscopeTrace[];
    hidden: ReadonlySet<string>;
    toggle: (name: string) => any;
}

/** Legend, current value, scale and extremes of each channel. Clicking one hides its line. */
export function ScopeChannels({hidden, toggle, traces}: ScopeChannelsProps) {
    if (traces.length === 0) {
        return <div/>;
    }
    return <div className={'fx-channels'}>
        {traces.map(({config, data, stats}) => <button
            type={'button'}
            key={config.name}
            className={'fx-channel'}
            aria-pressed={!hidden.has(config.name)}
            title={`${config.name}: min ${formatReading(stats.min)}, max ${formatReading(stats.max)} ${config.unit}\n`
                + (hidden.has(config.name) ? tr('Click to show it') : tr('Click to hide it'))}
            onClick={() => toggle(config.name)}
        >
            <span className={'fx-channel-key'} style={{background: config.wavecolor}}/>
            <span className={'fx-channel-name'}>{config.name}</span>
            <span className={'fx-channel-div'}>{formatScale(config.perDiv)}{config.unit}/div</span>
            <span className={'fx-channel-value'}>
                {formatReading(data[data.length - 1])} <small>{config.unit}</small>
            </span>
            <span className={'fx-channel-stats'}>
                max {formatReading(stats.max)}<br/>min {formatReading(stats.min)}
            </span>
        </button>)}
    </div>;
}

function formatScale(perDiv: number) {
    return Number(perDiv.toFixed(2)).toString();
}

export function toggleInSet(old: ReadonlySet<string>, name: string): ReadonlySet<string> {
    const result = new Set(old);
    if (!result.delete(name)) {
        result.add(name);
    }
    return result;
}
