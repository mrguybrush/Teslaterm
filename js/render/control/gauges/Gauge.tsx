import React from "react";
import {tr} from "../../../common/i18n";
import {MeterConfig} from "../../../common/IPCConstantsToRenderer";

export interface GaugeProps {
    value: number;
    config: MeterConfig;
}

export interface GaugeDisplayProps extends GaugeProps {
    // Keeps a mark at the highest value seen. Only makes sense for live data, not when scrubbing
    // back and forth through a recording.
    holdPeak?: boolean;
}

interface GaugeState {
    peak?: number;
}

const CENTER_X = 60;
const CENTER_Y = 57;
const RADIUS = 46;
const START_DEG = 150;
const SEGMENTS = 40;
const SEGMENT_DEG = 240 / SEGMENTS;
const SEGMENT_GAP_DEG = 2;

function pointAt(deg: number) {
    const rad = deg * Math.PI / 180;
    return `${(CENTER_X + RADIUS * Math.cos(rad)).toFixed(2)} ${(CENTER_Y + RADIUS * Math.sin(rad)).toFixed(2)}`;
}

/** Arc over the given segments; its dashes line up with the segments whatever its length. */
function segmentArc(from: number, count: number) {
    const start = START_DEG + from * SEGMENT_DEG;
    const sweep = count * SEGMENT_DEG;
    return {
        d: `M${pointAt(start)} A${RADIUS} ${RADIUS} 0 ${sweep > 180 ? 1 : 0} 1 ${pointAt(start + sweep)}`,
        pathLength: sweep,
        strokeDasharray: `${SEGMENT_DEG - SEGMENT_GAP_DEG} ${SEGMENT_GAP_DEG}`,
    };
}

const TRACK = segmentArc(0, SEGMENTS);

// Readings span everything from a duty cycle in percent to an ontime in the tens of thousands, so a
// fixed number of decimals would either lose resolution or not fit the dial.
export function formatReading(value: number | undefined): string {
    if (value === undefined || !Number.isFinite(value)) {
        return '–';
    }
    const magnitude = Math.abs(value);
    if (magnitude >= 1000) {
        return value.toFixed(0);
    }
    return magnitude >= 100 ? value.toFixed(1) : value.toFixed(2);
}

export function gaugeFraction({config, value}: GaugeProps): number {
    const span = config.max - config.min;
    return span > 0 && Number.isFinite(value) ? Math.max(0, Math.min(1, (value - config.min) / span)) : 0;
}

/** A dial built from forty segments, like the turns of a winding. */
export class Gauge extends React.Component<GaugeDisplayProps, GaugeState> {
    public static getDerivedStateFromProps(props: GaugeDisplayProps, state: GaugeState): Partial<GaugeState> | null {
        if (!props.holdPeak || !Number.isFinite(props.value)) {
            return null;
        }
        return state.peak === undefined || props.value > state.peak ? {peak: props.value} : null;
    }

    public constructor(props: GaugeDisplayProps) {
        super(props);
        this.state = {};
    }

    public render() {
        const {config, holdPeak, value} = this.props;
        const fraction = gaugeFraction(this.props);
        const lit = Math.round(fraction * SEGMENTS);
        const peak = holdPeak ? this.state.peak : undefined;
        const peakSegment = peak === undefined ? 0 : Math.round(gaugeFraction({config, value: peak}) * SEGMENTS);
        const level = fraction > .9 ? ' over' : fraction > .75 ? ' high' : '';
        const range = `${config.name} ${formatReading(value)} (${tr('{min} to {max}', {min: config.min, max: config.max})})`;
        return <div
            className={'tt-gauge' + level}
            title={peak === undefined ?
                range :
                `${range}\n${tr('Peak {value}, click to reset', {value: formatReading(peak)})}`}
            onClick={holdPeak ? () => this.setState({peak: value}) : undefined}
        >
            <svg viewBox={'8 5 104 83'} aria-hidden={true}>
                <path className={'tt-gauge-track'} {...TRACK}/>
                {lit > 0 && <path className={'tt-gauge-fill'} {...segmentArc(0, lit)}/>}
                {peakSegment > lit && <path className={'tt-gauge-peak'} {...segmentArc(peakSegment - 1, 1)}/>}
                <text className={'tt-gauge-value'} x={CENTER_X} y={65}>{formatReading(value)}</text>
                <text className={'tt-gauge-limit'} x={33} y={87}>{config.min}</text>
                <text className={'tt-gauge-limit'} x={87} y={87}>{config.max}</text>
            </svg>
            {config.name && <div className={'tt-gauge-name'}>{config.name}</div>}
        </div>;
    }
}
