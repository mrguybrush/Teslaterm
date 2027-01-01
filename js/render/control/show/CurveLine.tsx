import React from "react";
import {tr} from "../../../common/i18n";
import {
    baseValue,
    curveLimits,
    MIN_POINT_DISTANCE,
    roundValue,
    shareToValue,
    valueAt,
    valueToShare,
    visibleCurve,
    withPoints,
} from "../../../common/ShowCurves";
import {CurveParameter, CurvePoint, roundTime, ShowBlock} from "../../../common/ShowTypes";
import {curveName, formatCurveValue, formatTime} from "./ShowFormat";

export interface CurveLineProps {
    block: ShowBlock;
    parameter: CurveParameter;
    // Pixels per second
    scale: number;
    maxOntime: number;
    maxBPS: number;
    select: () => any;
    // All changes with the same key belong to one drag
    change: (changes: Partial<ShowBlock>, key?: string) => any;
    // Takes and returns a time on the timeline
    snapTime: (time: number) => number;
}

interface CurveLineState {
    // Point whose value is shown, or the line between two of them
    active?: number | 'line';
}

interface LineDrag {
    // The block as it was before
    block: ShowBlock;
    // Indices of the points that move. Without any the whole line does.
    points: number[];
    // Only for a single point, a part of the line can not be moved sideways
    sideways: boolean;
    key: string;
    startX: number;
    startY: number;
    moved: boolean;
}

const DRAG_THRESHOLD_PX = 3;
// Clicking this close to the line adds the point exactly on it
const ON_LINE_PX = 7;

let dragCount = 0;

/** The line for one value of a block, as in video editors: points can be added to it and dragged. */
export class CurveLine extends React.Component<CurveLineProps, CurveLineState> {
    private readonly areaRef = React.createRef<HTMLDivElement>();
    private drag?: LineDrag;

    constructor(props: CurveLineProps) {
        super(props);
        this.state = {};
    }

    /** Adds a point where the mouse is. */
    public addPoint(clientX: number, clientY: number) {
        const {block, parameter} = this.props;
        const area = this.areaRef.current.getBoundingClientRect();
        const time = roundTime(Math.max(0, Math.min(block.duration, (clientX - area.left) / this.props.scale)));
        const onLine = valueAt(block, parameter, time);
        const close = Math.abs(clientY - area.top - this.yOf(onLine) * area.height) <= ON_LINE_PX;
        const value = close ? roundValue(parameter, onLine) : this.toValue(1 - (clientY - area.top) / area.height);
        const points = this.points;
        if (points.every((point) => Math.abs(point.time - time) >= MIN_POINT_DISTANCE)) {
            this.props.change(withPoints(
                block, parameter, [...points, {time, value}].sort((a, b) => a.time - b.time),
            ));
        }
    }

    public render() {
        const {block, parameter} = this.props;
        const line = visibleCurve(block, parameter)
            .map(({time, value}) => `${time},${this.yOf(value)}`)
            .join(' ');
        return <div className={'fx-show-line'} ref={this.areaRef}>
            <svg viewBox={`0 0 ${block.duration} 1`} preserveAspectRatio={'none'} aria-hidden={true}>
                <polyline points={line}/>
                <polyline
                    className={'grip'}
                    points={line}
                    {...this.dragHandlers((ev) => this.pointsAround(ev.clientX), false)}
                />
            </svg>
            {this.points.map((point, i) => this.renderPoint(point, i))}
            {this.renderValue()}
        </div>;
    }

    private get points(): CurvePoint[] {
        return this.props.block.curves?.[this.props.parameter] ?? [];
    }

    private get limits() {
        return curveLimits(this.props.parameter, this.props.maxOntime, this.props.maxBPS);
    }

    // From 0 at the top to 1
    private yOf(value: number) {
        return 1 - valueToShare(this.props.parameter, value, ...this.limits);
    }

    private toValue(share: number) {
        return shareToValue(this.props.parameter, share, ...this.limits);
    }

    private renderPoint(point: CurvePoint, index: number) {
        const {block, parameter} = this.props;
        // Trimming a block does not lose points, they come back when it gets longer again
        if (point.time < 0 || point.time > block.duration) {
            return undefined;
        }
        const show = () => this.setState({active: index});
        const hide = () => !this.drag && this.setState({active: undefined});
        return <i
            key={index}
            className={'fx-show-point'}
            role={'button'}
            tabIndex={0}
            aria-label={`${curveName(parameter)} ${this.describe(point)}`}
            style={{left: `${point.time / block.duration * 100}%`, top: `${this.yOf(point.value) * 100}%`}}
            onMouseEnter={show}
            onMouseLeave={hide}
            onFocus={show}
            onBlur={hide}
            onDoubleClick={(ev) => {
                ev.stopPropagation();
                this.remove(index);
            }}
            onKeyDown={(ev) => this.onKeyDown(ev, index)}
            {...this.dragHandlers(() => [index], true)}
        />;
    }

    private renderValue() {
        const {block, parameter} = this.props;
        const {active} = this.state;
        const point = active === 'line' ?
            {time: block.duration / 2, value: valueAt(block, parameter, block.duration / 2)} : this.points[active];
        if (!point || (active === 'line' && this.points.length > 0)) {
            return undefined;
        }
        const x = Math.max(0, Math.min(1, point.time / block.duration)) * 100;
        const y = this.yOf(point.value) * 100;
        // Always on the side with more room
        return <span
            className={'fx-show-line-value'}
            style={{left: `${x}%`, top: `${y}%`, transform: `translate(${-x}%, ${y > 50 ? '-150%' : '50%'})`}}
        >{active === 'line' ? formatCurveValue(parameter, point.value) : this.describe(point)}</span>;
    }

    private describe({time, value}: CurvePoint) {
        const {block, parameter} = this.props;
        return `${formatCurveValue(parameter, value)}, ${formatTime(block.start + time, 2)}`;
    }

    private pointsAround(clientX: number): number[] {
        const time = (clientX - this.areaRef.current.getBoundingClientRect().left) / this.props.scale;
        const next = this.points.findIndex((point) => point.time > time);
        const last = this.points.length - 1;
        if (next === 0 || last < 1) {
            return last < 0 ? [] : [0];
        }
        return next < 0 ? [last] : [next - 1, next];
    }

    private remove(index: number) {
        const {block, parameter} = this.props;
        this.setState({active: undefined});
        this.props.change(withPoints(block, parameter, this.points.filter((_, i) => i !== index)));
    }

    private dragHandlers(getPoints: (ev: React.PointerEvent) => number[], sideways: boolean) {
        return {
            // Called after every end of a drag, even if it was interrupted
            onLostPointerCapture: () => {
                this.drag = undefined;
                this.setState({active: undefined});
            },
            onPointerDown: (ev: React.PointerEvent<Element>) => {
                // With these keys blocks are selected
                if (ev.button !== 0 || ev.shiftKey || ev.ctrlKey || ev.metaKey) {
                    return;
                }
                ev.stopPropagation();
                ev.currentTarget.setPointerCapture(ev.pointerId);
                this.props.select();
                const points = getPoints(ev);
                this.drag = {
                    block: this.props.block,
                    key: 'line' + (++dragCount),
                    moved: false,
                    points,
                    sideways,
                    startX: ev.clientX,
                    startY: ev.clientY,
                };
                this.setState({active: points.length > 0 ? points[0] : 'line'});
            },
            onPointerMove: (ev: React.PointerEvent<Element>) => {
                if (this.drag && ev.currentTarget.hasPointerCapture(ev.pointerId)) {
                    ev.stopPropagation();
                    this.onDrag(ev);
                }
            },
        };
    }

    private onDrag({altKey, clientX, clientY}: React.PointerEvent) {
        const {drag} = this;
        const {parameter, scale} = this.props;
        if (!drag.moved && Math.hypot(clientX - drag.startX, clientY - drag.startY) < DRAG_THRESHOLD_PX) {
            return;
        }
        drag.moved = true;
        const {block} = drag;
        const up = (drag.startY - clientY) / this.areaRef.current.clientHeight;
        const moveValue = (value: number) => this.toValue(1 - this.yOf(value) + up);
        if (drag.points.length === 0) {
            this.props.change({[parameter]: moveValue(baseValue(block, parameter))} as Partial<ShowBlock>, drag.key);
            return;
        }
        const points = [...block.curves[parameter]];
        for (const index of drag.points) {
            let {time} = points[index];
            if (drag.sideways) {
                time += (clientX - drag.startX) / scale;
                time = altKey ? time : this.props.snapTime(block.start + time) - block.start;
            }
            points[index] = {time: limitTime(block, points, index, time), value: moveValue(points[index].value)};
        }
        this.props.change(withPoints(block, parameter, points), drag.key);
    }

    private onKeyDown(ev: React.KeyboardEvent, index: number) {
        const {block, parameter} = this.props;
        const point = this.points[index];
        const size = ev.shiftKey ? 10 : 1;
        const valueStep = (parameter === 'volume' ? 0.01 : 1) * size;
        const change = (time: number, value: number) => {
            const [min, max] = this.limits;
            const points = [...this.points];
            points[index] = {
                time: limitTime(block, points, index, time),
                value: roundValue(parameter, Math.max(min, Math.min(max, value))),
            };
            this.props.change(withPoints(block, parameter, points), `line-keys-${block.id}-${index}`);
        };
        const action = {
            ArrowDown: () => change(point.time, point.value - valueStep),
            ArrowLeft: () => change(point.time - 0.01 * size, point.value),
            ArrowRight: () => change(point.time + 0.01 * size, point.value),
            ArrowUp: () => change(point.time, point.value + valueStep),
            Backspace: () => this.remove(index),
            Delete: () => this.remove(index),
        }[ev.key];
        if (action) {
            // Delete would otherwise remove the whole block
            ev.preventDefault();
            ev.stopPropagation();
            action();
        }
    }
}

/** A point stays between its neighbours and inside the block. */
function limitTime(block: ShowBlock, points: CurvePoint[], index: number, time: number) {
    const min = Math.max(0, (points[index - 1]?.time ?? -Infinity) + MIN_POINT_DISTANCE);
    const max = Math.min(block.duration, (points[index + 1]?.time ?? Infinity) - MIN_POINT_DISTANCE);
    return roundTime(Math.max(min, Math.min(max, time)));
}

/** Shown instead of the slider for a value that has points. */
export function CurveNote(props: { block: ShowBlock, parameter: CurveParameter, title: string, clear: () => any }) {
    const count = props.block.curves[props.parameter].length;
    return <div className={'fx-param fx-show-curve-note'}>
        <div className={'fx-param-head'}><span className={'fx-param-name'}>{props.title}</span></div>
        <span>{count === 1 ? tr('Line with 1 point') : tr('Line with {count} points', {count})}</span>
        <button type={'button'} className={'btn btn-secondary btn-sm'} onClick={props.clear}>
            {tr('Remove points')}
        </button>
    </div>;
}
