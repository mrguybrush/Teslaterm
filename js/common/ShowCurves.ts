import {CurveParameter, CurvePoint, MAX_BURST_MS, MIN_BPS, ShowBlock, ShowCurves} from "./ShowTypes";

const CURVE_PARAMETERS: CurveParameter[] = ['ontime', 'bps', 'volume', 'burstOn', 'burstOff'];

/** Smallest time between two points, in seconds */
export const MIN_POINT_DISTANCE = 0.01;

export function hasParameter(block: ShowBlock, parameter: CurveParameter): boolean {
    return block.type === 'normal' || parameter === 'ontime' || parameter === 'volume';
}

/** The value without a curve, as set with the slider. */
export function baseValue(block: ShowBlock, parameter: CurveParameter): number {
    return (block as any)[parameter];
}

// As exact as it can be heard. Finer steps would only mean more commands for the coil.
export function roundValue(parameter: CurveParameter, value: number): number {
    return parameter === 'volume' ? Math.round(value * 100) / 100 : Math.round(value);
}

// Going from 50 to 100 BPS sounds like the same distance as going from 100 to 200
function between(parameter: CurveParameter, from: number, to: number, share: number) {
    return parameter === 'bps' ? from * Math.pow(to / from, share) : from + (to - from) * share;
}

/** Where a value is between both limits, from 0 to 1. With this straight lines are what will be played. */
export function valueToShare(parameter: CurveParameter, value: number, min: number, max: number): number {
    const limited = Math.max(min, Math.min(max, value));
    return parameter === 'bps' ?
        Math.log(limited / min) / Math.log(max / min) :
        (limited - min) / (max - min);
}

export function shareToValue(parameter: CurveParameter, share: number, min: number, max: number): number {
    return roundValue(parameter, between(parameter, min, max, Math.max(0, Math.min(1, share))));
}

export function curveLimits(parameter: CurveParameter, maxOntime: number, maxBPS: number): [number, number] {
    switch (parameter) {
        case 'ontime':
            return [0, maxOntime];
        case 'bps':
            return [MIN_BPS, maxBPS];
        case 'volume':
            return [0, 1];
        default:
            return [0, MAX_BURST_MS];
    }
}

/** The value at a time within the block. Before the first and after the last point it stays the same. */
export function valueAt(block: ShowBlock, parameter: CurveParameter, time: number): number {
    const points = block.curves?.[parameter];
    if (!points) {
        return baseValue(block, parameter);
    }
    const next = points.findIndex((point) => point.time > time);
    if (next === 0) {
        return points[0].value;
    } else if (next < 0) {
        return points[points.length - 1].value;
    }
    const from = points[next - 1];
    const to = points[next];
    return between(parameter, from.value, to.value, (time - from.time) / (to.time - from.time));
}

/** Points which result in the same curve, but start and end exactly with the block. */
export function visibleCurve(block: ShowBlock, parameter: CurveParameter): CurvePoint[] {
    const inside = (block.curves?.[parameter] ?? []).filter(({time}) => time > 0 && time < block.duration);
    return [
        {time: 0, value: valueAt(block, parameter, 0)},
        ...inside,
        {time: block.duration, value: valueAt(block, parameter, block.duration)},
    ];
}

/** Lowest and highest value within the block */
export function valueRange(block: ShowBlock, parameter: CurveParameter): [number, number] {
    const values = visibleCurve(block, parameter).map(({value}) => value);
    return [Math.min(...values), Math.max(...values)].map((v) => roundValue(parameter, v)) as [number, number];
}

/** The block as it is at this time within it: every value with a curve is replaced, and there are no curves left. */
export function blockAtTime(block: ShowBlock, time: number): ShowBlock {
    const result: any = {...block, curves: undefined};
    for (const parameter of CURVE_PARAMETERS) {
        if (block.curves?.[parameter]) {
            result[parameter] = roundValue(parameter, valueAt(block, parameter, time));
        }
    }
    return result;
}

/** What has to be changed in the block for these points. Without any the line stays where the last one was. */
export function withPoints(block: ShowBlock, parameter: CurveParameter, points: CurvePoint[]): Partial<ShowBlock> {
    const curves: ShowCurves = {...block.curves};
    if (points.length > 0) {
        curves[parameter] = points;
        return {curves};
    }
    const last = curves[parameter]?.[0].value ?? baseValue(block, parameter);
    delete curves[parameter];
    return {curves: Object.keys(curves).length > 0 ? curves : undefined, [parameter]: last} as Partial<ShowBlock>;
}

/** For when the start of the block moves, but the curves should stay where they are in time. */
export function shiftCurves(curves: ShowCurves | undefined, seconds: number): ShowCurves | undefined {
    return curves && mapCurves(curves, (point) => ({...point, time: point.time + seconds}));
}

export function scaleOntimeCurve(curves: ShowCurves | undefined, factor: number): ShowCurves | undefined {
    return curves && mapCurves(
        curves, (point, parameter) => parameter === 'ontime' ? {...point, value: point.value * factor} : point,
    );
}

function mapCurves(curves: ShowCurves, map: (point: CurvePoint, parameter: CurveParameter) => CurvePoint): ShowCurves {
    const result: ShowCurves = {};
    for (const parameter of CURVE_PARAMETERS) {
        if (curves[parameter]) {
            result[parameter] = curves[parameter].map((point) => map(point, parameter));
        }
    }
    return result;
}
