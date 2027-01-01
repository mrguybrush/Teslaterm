import React from "react";
import {tr} from "../../../common/i18n";
import {MidiSong} from "../../../common/MidiSong";
import {hasParameter, valueRange, valueToShare, visibleCurve} from "../../../common/ShowCurves";
import {
    blockEnd,
    CurveParameter,
    hasBursts,
    MidiBlock,
    NormalBlock,
    roundTime,
    ShowBlock,
} from "../../../common/ShowTypes";
import {CurveLine} from "./CurveLine";
import {changeBlock, moveBlock, snap, trimStart} from "./ShowEditing";
import {curveUnit, formatTime, songName} from "./ShowFormat";

export interface ShowTimelineProps {
    blocks: ShowBlock[];
    selectedID?: string;
    // Pixels per second
    scale: number;
    maxOntime: number;
    maxBPS: number;
    // The value whose line is shown in the blocks
    line?: CurveParameter;
    // Of the whole track, see ShowTrack
    power: number;
    getSong: (filename: string) => MidiSong | undefined;
    isMissing: (filename: string) => boolean;
    select: (id: string | undefined) => any;
    seek: (time: number) => any;
    // All changes with the same key belong to one drag
    change: (blocks: ShowBlock[], key: string) => any;
    // Keeps the given time at the same place on screen
    zoom: (factor: number) => any;
}

interface ShowTimelineState {
    scrollLeft: number;
    width: number;
}

type DragPart = 'start' | 'end' | 'all';

interface Drag {
    part: DragPart;
    id: string;
    // The blocks as they were before
    blocks: ShowBlock[];
    key: string;
    startX: number;
    moved: boolean;
}

const MIN_LABEL_PX = 64;
const LABEL_STEPS = [0.1, 0.5, 1, 2, 5, 10, 20, 30, 60, 120, 300, 600, 1800];
const SNAP_PX = 8;
const DRAG_THRESHOLD_PX = 3;
// As in .fx-show-line
const LINE_MARGIN_PX = 7;
// Room after the last block to add more
const TAIL_PX = 160;

function describeValue(block: ShowBlock, parameter: CurveParameter) {
    const [min, max] = valueRange(block, parameter);
    return `${min === max ? min : min + '–' + max} ${curveUnit(parameter)}`;
}

// Drawing a file with thousands of notes takes a while, and while dragging this would be needed for every frame
const notePaths = new WeakMap<MidiSong, string>();

function getNotePath(song: MidiSong): string {
    if (!notePaths.has(song)) {
        const numbers = song.notes.map(({note}) => note);
        const highest = numbers.reduce((a, b) => Math.max(a, b), 0);
        const range = Math.max(12, highest - numbers.reduce((a, b) => Math.min(a, b), 127));
        notePaths.set(song, song.notes.map(({end, note, start}) => {
            const y = (highest - note) / (range + 1) * 100;
            const width = Math.max(0.02, end - start);
            return `M${start.toFixed(2)} ${y.toFixed(1)}h${width.toFixed(2)}v${(100 / (range + 1)).toFixed(1)}h-${width.toFixed(2)}z`;
        }).join(''));
    }
    return notePaths.get(song);
}

/** The track with its blocks, the ruler above it and the playhead. */
export class ShowTimeline extends React.Component<ShowTimelineProps, ShowTimelineState> {
    private readonly scrollRef = React.createRef<HTMLDivElement>();
    private readonly playheadRef = React.createRef<HTMLDivElement>();
    private readonly lines = new Map<string, CurveLine>();
    private drag?: Drag;
    private dragCount = 0;
    private position = 0;
    private zoomCenter?: { time: number, x: number };
    private observer?: ResizeObserver;

    constructor(props: ShowTimelineProps) {
        super(props);
        this.state = {scrollLeft: 0, width: 0};
    }

    public componentDidMount() {
        const element = this.scrollRef.current;
        // React would register this as a passive listener, which can not keep the page from scrolling
        element.addEventListener('wheel', this.onWheel, {passive: false});
        this.observer = new ResizeObserver(() => this.setState({width: element.clientWidth}));
        this.observer.observe(element);
    }

    public componentDidUpdate(old: ShowTimelineProps) {
        if (old.scale !== this.props.scale) {
            const element = this.scrollRef.current;
            if (!this.zoomCenter) {
                // The playhead stays where it is, or if it can not be seen the middle
                const playheadX = this.position * old.scale - element.scrollLeft;
                const x = playheadX >= 0 && playheadX <= element.clientWidth ? playheadX : element.clientWidth / 2;
                this.zoomCenter = {time: (element.scrollLeft + x) / old.scale, x};
            }
            element.scrollLeft = this.zoomCenter.time * this.props.scale - this.zoomCenter.x;
            this.zoomCenter = undefined;
            this.setPosition(this.position, false);
        }
    }

    public componentWillUnmount() {
        this.scrollRef.current?.removeEventListener('wheel', this.onWheel);
        this.observer?.disconnect();
    }

    /** Moves the playhead without rendering everything again. */
    public setPosition(position: number, follow: boolean) {
        this.position = position;
        const x = position * this.props.scale;
        if (this.playheadRef.current) {
            this.playheadRef.current.style.transform = `translateX(${x}px)`;
        }
        const element = this.scrollRef.current;
        if (follow && element && (x < element.scrollLeft || x > element.scrollLeft + element.clientWidth - 24)) {
            element.scrollLeft = Math.max(0, x - 48);
        }
    }

    /** Scrolls to the start and returns the scale at which the whole show can be seen. */
    public prepareFit(length: number) {
        this.scrollRef.current.scrollLeft = 0;
        this.zoomCenter = {time: 0, x: 0};
        return Math.max(1, (this.scrollRef.current?.clientWidth ?? 600) - 24) / Math.max(length, 1);
    }

    public render() {
        const {blocks, scale} = this.props;
        const end = blocks.length > 0 ? blockEnd(blocks[blocks.length - 1]) : 0;
        const contentWidth = Math.max(this.state.width, end * scale + TAIL_PX);
        return <div
            className={'fx-show-scroll'}
            ref={this.scrollRef}
            onScroll={(ev) => this.setState({scrollLeft: ev.currentTarget.scrollLeft})}
        >
            <div className={'fx-show-content'} style={{width: contentWidth}}>
                <div
                    className={'fx-show-ruler'}
                    onPointerDown={(ev) => {
                        ev.currentTarget.setPointerCapture(ev.pointerId);
                        this.seekTo(ev);
                    }}
                    onPointerMove={(ev) => ev.currentTarget.hasPointerCapture(ev.pointerId) && this.seekTo(ev)}
                >{this.renderLabels()}</div>
                <div
                    className={'fx-show-track'}
                    onPointerDown={(ev) => {
                        if (ev.target === ev.currentTarget) {
                            this.props.select(undefined);
                            this.seekTo(ev);
                        }
                    }}
                >
                    {
                        // Ordered by ID: otherwise the block being dragged would be taken out of the page and put
                        // back in when it passes another one, which ends the drag
                        [...blocks].sort((a, b) => a.id < b.id ? -1 : 1).map((block) => this.renderBlock(block))
                    }
                    {blocks.length === 0 && <p className={'fx-show-hint'}>
                        {tr('Insert a block with the buttons above.')}
                    </p>}
                </div>
                <div className={'fx-show-playhead'} ref={this.playheadRef}/>
            </div>
        </div>;
    }

    private renderLabels() {
        const {scale} = this.props;
        const {scrollLeft, width} = this.state;
        const step = LABEL_STEPS.find((s) => s * scale >= MIN_LABEL_PX) ?? LABEL_STEPS[LABEL_STEPS.length - 1];
        const labels: React.ReactNode[] = [];
        const first = Math.max(0, Math.floor(scrollLeft / scale / step) - 1);
        for (let i = first; i * step * scale < scrollLeft + width; ++i) {
            labels.push(<span
                key={i}
                style={{left: i * step * scale, width: step * scale}}
            >{formatTime(i * step, step < 1 ? 1 : 0)}</span>);
        }
        return labels;
    }

    private renderBlock(block: ShowBlock) {
        const {isMissing, scale, selectedID} = this.props;
        const missing = block.type === 'midi' && isMissing(block.filename);
        const title = block.type === 'midi' ? songName(block.filename) : tr('Normal operation');
        const details = block.type === 'midi' ?
            tr('up to {ontime} µs', {ontime: valueRange(block, 'ontime')[1]}) :
            `${describeValue(block, 'ontime')}, ${describeValue(block, 'bps')}`;
        const classes = ['fx-show-block', block.type];
        if (missing) {
            classes.push('missing');
        }
        return <div
            key={block.id}
            className={classes.join(' ')}
            role={'button'}
            tabIndex={0}
            aria-pressed={block.id === selectedID}
            aria-label={`${title}, ${formatTime(block.start, 1)}`}
            title={missing ? tr('This file is no longer in the MIDI archive') : `${title}\n${details}`}
            style={{left: block.start * scale, width: Math.max(4, block.duration * scale)}}
            onFocus={() => this.props.select(block.id)}
            onDoubleClick={(ev) => this.lines.get(block.id)?.addPoint(ev.clientX, ev.clientY)}
            {...this.dragHandlers(block, 'all')}
        >
            {block.type === 'midi' ? this.renderNotes(block) : this.renderPulses(block)}
            {this.renderLine(block)}
            <span className={'fx-show-block-title'}>{title}</span>
            <span className={'fx-show-block-details'}>{missing ? tr('File is missing') : details}</span>
            <i className={'fx-show-edge'} {...this.dragHandlers(block, 'start')}/>
            <i className={'fx-show-edge end'} {...this.dragHandlers(block, 'end')}/>
        </div>;
    }

    private renderLine(block: ShowBlock) {
        const {line, maxBPS, maxOntime, scale} = this.props;
        return line && hasParameter(block, line) && <CurveLine
            key={line}
            ref={(element) => element ? this.lines.set(block.id, element) : this.lines.delete(block.id)}
            block={block}
            parameter={line}
            scale={scale}
            maxOntime={maxOntime}
            maxBPS={maxBPS}
            select={() => this.props.select(block.id)}
            change={(changes, key) => this.props.change(changeBlock(this.props.blocks, block.id, changes), key)}
            snapTime={(time) => roundTime(snap(time, [this.position], SNAP_PX / scale))}
        />;
    }

    // As high as the ontime, and with a gap wherever a burst pauses
    private renderPulses(block: NormalBlock) {
        const {maxOntime, power, scale} = this.props;
        const style: React.CSSProperties = {opacity: 0.3 + 0.7 * valueRange(block, 'volume')[1]};
        // The same distance to the edges as the line has
        const heightOf = (ontime: number) => {
            const share = valueToShare('ontime', ontime * power, 0, maxOntime);
            return share === 0 ? '0px' : `(${share} * (100% - ${2 * LINE_MARGIN_PX}px) + ${LINE_MARGIN_PX}px)`;
        };
        if (block.curves?.ontime) {
            const corners = visibleCurve(block, 'ontime').map(({time, value}) =>
                `${time / block.duration * 100}% calc(100% - ${heightOf(value)})`);
            style.height = '100%';
            style.clipPath = `polygon(0 100%, ${corners.join(', ')}, 100% 100%)`;
        } else {
            style.height = `calc(${heightOf(block.ontime)})`;
        }
        const period = (block.burstOn + block.burstOff) / 1000 * scale;
        if (hasBursts(block) && !block.curves?.burstOn && !block.curves?.burstOff && period >= 3) {
            const on = block.burstOn / 1000 * scale;
            const mask = `repeating-linear-gradient(90deg, #000 0 ${on}px, transparent ${on}px ${period}px)`;
            style.maskImage = mask;
            style.WebkitMaskImage = mask;
        }
        return <i className={'fx-show-level'} style={style}/>;
    }

    private renderNotes(block: MidiBlock) {
        const song = this.props.getSong(block.filename);
        return song && <svg
            className={'fx-show-notes'}
            viewBox={`${block.offset} 0 ${block.duration} 100`}
            preserveAspectRatio={'none'}
            style={{
                opacity: 0.35 + 0.65 * valueRange(block, 'volume')[1] *
                    Math.min(1, valueRange(block, 'ontime')[1] * this.props.power / this.props.maxOntime),
            }}
        ><path d={getNotePath(song)}/></svg>;
    }

    private dragHandlers(block: ShowBlock, part: DragPart) {
        return {
            onPointerDown: (ev: React.PointerEvent<HTMLElement>) => {
                if (ev.button !== 0) {
                    return;
                }
                ev.stopPropagation();
                ev.currentTarget.setPointerCapture(ev.pointerId);
                this.props.select(block.id);
                this.drag = {
                    blocks: this.props.blocks,
                    id: block.id,
                    key: 'drag' + (++this.dragCount),
                    moved: false,
                    part,
                    startX: ev.clientX + this.scrollRef.current.scrollLeft,
                };
            },
            onPointerMove: (ev: React.PointerEvent<HTMLElement>) => {
                if (this.drag && ev.currentTarget.hasPointerCapture(ev.pointerId)) {
                    ev.stopPropagation();
                    this.onDrag(ev.clientX + this.scrollRef.current.scrollLeft, ev.altKey);
                }
            },
            onPointerUp: () => this.drag = undefined,
        };
    }

    private onDrag(x: number, free: boolean) {
        const drag = this.drag;
        const {scale} = this.props;
        if (!drag.moved && Math.abs(x - drag.startX) < DRAG_THRESHOLD_PX) {
            return;
        }
        drag.moved = true;
        const block = drag.blocks.find(({id}) => id === drag.id);
        const delta = (x - drag.startX) / scale;
        const targets = free ? [] : this.getSnapTargets(drag);
        const tolerance = SNAP_PX / scale;
        let result: ShowBlock[];
        if (drag.part === 'start') {
            result = trimStart(drag.blocks, drag.id, snap(block.start + delta, targets, tolerance));
        } else if (drag.part === 'end') {
            const end = snap(blockEnd(block) + delta, targets, tolerance);
            result = changeBlock(drag.blocks, drag.id, {duration: end - block.start});
        } else {
            // Either edge can snap, whichever is closer to something
            const start = block.start + delta;
            const end = start + block.duration;
            const startShift = snap(start, targets, tolerance) - start;
            const endShift = snap(end, targets, tolerance) - end;
            const useEnd = startShift === 0 || (endShift !== 0 && Math.abs(endShift) < Math.abs(startShift));
            result = moveBlock(drag.blocks, drag.id, start + (useEnd ? endShift : startShift));
        }
        this.props.change(result, drag.key);
    }

    private getSnapTargets(drag: Drag): number[] {
        const targets = [0, this.position];
        for (const block of drag.blocks) {
            if (block.id !== drag.id) {
                targets.push(block.start, blockEnd(block));
            }
        }
        return targets;
    }

    private seekTo(ev: React.PointerEvent) {
        const left = this.scrollRef.current.getBoundingClientRect().left;
        const time = (ev.clientX - left + this.scrollRef.current.scrollLeft) / this.props.scale;
        const edges: number[] = [0];
        this.props.blocks.forEach((block) => edges.push(block.start, blockEnd(block)));
        this.props.seek(Math.max(0, ev.altKey ? time : snap(time, edges, SNAP_PX / this.props.scale)));
    }

    private readonly onWheel = (ev: WheelEvent) => {
        const element = this.scrollRef.current;
        if (ev.ctrlKey) {
            ev.preventDefault();
            const x = ev.clientX - element.getBoundingClientRect().left;
            this.zoomCenter = {time: (element.scrollLeft + x) / this.props.scale, x};
            this.props.zoom(ev.deltaY < 0 ? 1.25 : 0.8);
        } else if (ev.deltaX === 0 && element.scrollWidth > element.clientWidth) {
            ev.preventDefault();
            element.scrollLeft += ev.deltaY;
        }
    }
}
