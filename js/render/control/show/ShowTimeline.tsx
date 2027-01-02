import React from "react";
import {ArrowBarLeft, ClipboardPlus, Trash} from "react-bootstrap-icons";
import {tr} from "../../../common/i18n";
import {MidiSong} from "../../../common/MidiSong";
import {songFor} from "../../../common/ShowTranspose";
import {hasParameter, valueRange, valueToShare, visibleCurve} from "../../../common/ShowCurves";
import {
    blockEnd,
    CurveParameter,
    hasBursts,
    MidiBlock,
    NormalBlock,
    roundTime,
    ShowBlock,
    ShowTempo,
    ShowTrack,
    isAudible,
    Show,
} from "../../../common/ShowTypes";
import {ContextMenu} from "./ContextMenu";
import {CurveLine} from "./CurveLine";
import {GridStep} from "./GridMenu";
import {changeBlock, closeGap, Gap, gapAt, moveBlocks, rippleMove, snap, trimStart} from "./ShowEditing";
import {curveUnit, formatTime, songName} from "./ShowFormat";

export interface ShowTimelineProps {
    tracks: ShowTrack[];
    trackHeight: number;
    // The marked one, which recordings and pasted blocks go to
    active: number;
    activate: (track: number) => any;
    toggle: (track: number, what: 'muted' | 'solo') => any;
    // A number of a coil, 'speakers' or 'off'
    setOutput: (track: number, output: string) => any;
    numCoils: number;
    removeTrack: (track: number) => any;
    // Those of the marked track
    blocks: ShowBlock[];
    selectedIDs: string[];
    // Moving a block also moves everything to the right of it
    ripple: boolean;
    gridStep: GridStep;
    tempo: ShowTempo;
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
    select: (ids: string[]) => any;
    seek: (time: number) => any;
    // All changes with the same key belong to one drag
    change: (blocks: ShowBlock[], key: string, track: number) => any;
    // Not set while there is nothing to paste
    paste?: (time: number) => any;
    // Keeps the given time at the same place on screen
    zoom: (factor: number) => any;
    // Blocks dragged into another track, moved in time by the given seconds
    transfer: (from: number, to: number, ids: string[], shift: number, key: string) => any;
    // The audio tracks, shown below those of the coil, and where the last of them ends
    audio?: React.ReactNode;
    audioEnd?: number;
}

interface ShowTimelineState {
    scrollLeft: number;
    width: number;
    // Drawn with the mouse to select all blocks it touches
    box?: Box;
    menu?: { x: number, y: number, time: number, gap?: Gap, track: number };
    // Where the dragged blocks would go, if that is not their own track
    dropTrack?: number;
}

// Relative to the track, the first corner is where the drag started
interface Box {
    x1: number;
    y1: number;
    x2: number;
    y2: number;
}

type DragPart = 'start' | 'end' | 'all';

interface Drag {
    part: DragPart;
    id: string;
    // All blocks that are moved together
    ids: string[];
    // The blocks as they were before
    blocks: ShowBlock[];
    key: string;
    track: number;
    startX: number;
    startY: number;
    // In seconds, if the blocks are over another track
    shift?: number;
    moved: boolean;
}

const MIN_LABEL_PX = 64;
const LABEL_STEPS = [0.1, 0.5, 1, 2, 5, 10, 20, 30, 60, 120, 300, 600, 1800];
const SNAP_PX = 8;
// Lines closer together can neither be told apart nor hit
const MIN_GRID_PX = 9;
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
    // What was selected before the box was drawn and stays selected
    private boxStart?: { x: number, y: number, keep: string[] };
    private dragCount = 0;
    // While the browser handles a mouse button being pressed, which also moves the focus
    private pressing = false;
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
        const {active, scale, tracks} = this.props;
        const end = Math.max(this.props.audioEnd ?? 0, ...tracks.map(({blocks}) => blocks.length > 0 ? blockEnd(blocks[blocks.length - 1]) : 0));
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
                {tracks.map((track, index) => <div
                    key={track.id}
                    data-track={index}
                    className={'fx-show-track' + (index === active ? ' active' : '') + (isAudible({tracks: this.props.tracks} as Show, track) ? '' : ' muted') +
                        (index === this.state.dropTrack ? ' drop' : '')}
                    style={{flex: `0 0 ${this.props.trackHeight}px`}}
                    onPointerDownCapture={(ev) => {
                        this.pressing = true;
                        setTimeout(() => this.pressing = false);
                        if (!(ev.target as Element).closest('.fx-show-track-head')) {
                            this.props.activate(index);
                        }
                    }}
                    onPointerDown={(ev) => this.startBox(ev, index)}
                    onPointerMove={(ev) => this.drawBox(ev, index)}
                    onPointerUp={(ev) => this.endBox(ev, index)}
                    onLostPointerCapture={() => {
                        this.boxStart = undefined;
                        this.setState({box: undefined});
                    }}
                    onContextMenu={(ev) => this.openMenu(ev, index)}
                >
                    {this.renderHead(track, index)}
                    {this.renderGrid(contentWidth)}
                    {this.state.menu?.gap && this.state.menu.track === index && <i className={'fx-show-gap'} style={{
                        left: this.state.menu.gap.start * scale,
                        width: (this.state.menu.gap.end - this.state.menu.gap.start) * scale,
                    }}/>}
                    {
                        // Ordered by ID: otherwise the block being dragged would be taken out of the page and put
                        // back in when it passes another one, which ends the drag
                        [...track.blocks].sort((x, y) => x.id < y.id ? -1 : 1)
                            .map((block) => this.renderBlock(block, index))
                    }
                    {track.blocks.length === 0 && <p className={'fx-show-hint'}>
                        {index === active ? tr('Insert a block with the buttons above.') : ''}
                    </p>}
                    {index === active && this.renderBox()}
                </div>)}
                {this.props.audio}
                <div className={'fx-show-playhead'} ref={this.playheadRef}/>
            </div>
            {this.renderMenu()}
        </div>;
    }

    private blocksOf(track: number) {
        return this.props.tracks[track]?.blocks ?? [];
    }

    /** Distance of the lines in seconds. Fewer are shown if there is no room for all of them. */
    private get gridSeconds(): number | undefined {
        const {gridStep, scale, tempo} = this.props;
        if (gridStep === 0) {
            return undefined;
        }
        const perBeat = 60 / tempo.bpm;
        let beats = gridStep === 'bar' ? tempo.beatsPerBar : gridStep;
        while (beats * perBeat * scale < MIN_GRID_PX) {
            beats = beats < tempo.beatsPerBar && beats * 2 > tempo.beatsPerBar ? tempo.beatsPerBar : beats * 2;
        }
        return beats * perBeat;
    }

    private renderGrid(width: number) {
        const step = this.gridSeconds;
        if (!step) {
            return undefined;
        }
        const {scale, tempo} = this.props;
        const bar = tempo.beatsPerBar * 60 / tempo.bpm;
        let lines = '';
        let bars = '';
        const end = (this.state.scrollLeft + this.state.width) / scale;
        for (let i = Math.floor(this.state.scrollLeft / scale / step); i * step <= end; ++i) {
            const part = `M${(i * step * scale).toFixed(2)} 0v999`;
            if (Math.abs(i * step / bar - Math.round(i * step / bar)) < 1e-6) {
                bars += part;
            } else {
                lines += part;
            }
        }
        return <svg className={'fx-show-grid'} width={width} aria-hidden={true}>
            <path d={lines}/>
            <path className={'bar'} d={bars}/>
        </svg>;
    }

    private renderHead(track: ShowTrack, index: number) {
        const name = tr('Track {number}', {number: index + 1});
        const muteLabel = tr(track.muted ? 'Unmute' : 'Mute');
        return <div className={'fx-show-track-head'} onPointerDown={(ev) => ev.stopPropagation()}>
            <button type={'button'} className={'name'} aria-pressed={index === this.props.active}
                onClick={() => this.props.activate(index)}>{name}</button>
            <button type={'button'} className={'mute'} aria-pressed={!!track.muted} title={muteLabel}
                aria-label={muteLabel} onClick={() => this.props.toggle(index, 'muted')}>M</button>
            <button type={'button'} className={'solo'} aria-pressed={!!track.solo} title={tr('Solo')}
                aria-label={tr('Solo')} onClick={() => this.props.toggle(index, 'solo')}>S</button>
            {this.renderOutput(track, index)}
            {this.props.tracks.length > 1 && <button
                type={'button'}
                title={tr('Delete track')}
                aria-label={tr('Delete track')}
                onClick={() => this.props.removeTrack(index)}
            ><Trash/></button>}
        </div>;
    }

    // What plays the track
    private renderOutput(track: ShowTrack, index: number) {
        const value = track.muted ? 'off' : track.speakers ? 'speakers' : String(track.coil ?? 1);
        const coils = Math.max(this.props.numCoils, track.coil ?? 1);
        return <select
            className={'output'}
            aria-label={tr('Output of the track')}
            title={tr('Output of the track')}
            value={value}
            onChange={(ev) => this.props.setOutput(index, ev.target.value)}
        >
            {Array.from({length: coils}, (_, i) => <option key={i} value={String(i + 1)}>
                {coils > 1 ? tr('Coil {number}', {number: i + 1}) : tr('Coil')}
            </option>)}
            <option value={'speakers'}>{tr('Speakers')}</option>
            <option value={'off'}>{tr('Off|output')}</option>
        </select>;
    }

    private renderBox() {
        const {box} = this.state;
        return box && <i className={'fx-show-box'} style={{
            height: Math.abs(box.y2 - box.y1),
            left: Math.min(box.x1, box.x2),
            top: Math.min(box.y1, box.y2),
            width: Math.abs(box.x2 - box.x1),
        }}/>;
    }

    private renderMenu() {
        const {menu} = this.state;
        const {paste} = this.props;
        return menu && <ContextMenu
            // Another click with the right button opens it somewhere else
            key={`${menu.x} ${menu.y}`}
            x={menu.x}
            y={menu.y}
            close={this.closeMenu}
        >
            <button
                type={'button'}
                className={'dropdown-item'}
                disabled={!menu.gap}
                title={menu.gap ? tr('Closes the gap: everything to the right of it moves left') :
                    tr('There is no gap here that could be closed')}
                onClick={() => this.props.change(
                    closeGap(this.blocksOf(menu.track), menu.gap), 'gap' + (++this.dragCount), menu.track,
                )}
            >
                <ArrowBarLeft/> {tr('Ripple Delete')}
                {menu.gap && <small>{formatTime(menu.gap.end - menu.gap.start, 1)}</small>}
            </button>
            <button
                type={'button'}
                className={'dropdown-item'}
                disabled={!paste}
                title={paste ? undefined : tr('Select blocks and copy them with Ctrl+C first')}
                onClick={() => paste(menu.time)}
            >
                <ClipboardPlus/> {tr('Paste here')} <small>{formatTime(menu.time, 1)}</small>
            </button>
        </ContextMenu>;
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

    private renderBlock(block: ShowBlock, track: number) {
        const {isMissing, scale, selectedIDs} = this.props;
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
            aria-pressed={selectedIDs.includes(block.id)}
            aria-label={`${title}, ${formatTime(block.start, 1)}`}
            title={missing ? tr('This file is no longer in the MIDI archive') : `${title}\n${details}`}
            style={{left: block.start * scale, width: Math.max(4, block.duration * scale)}}
            // With the mouse this is done when it is pressed
            onFocus={() => !this.pressing && this.props.select([block.id])}
            onDoubleClick={(ev) => this.lines.get(block.id)?.addPoint(ev.clientX, ev.clientY)}
            {...this.dragHandlers(block, 'all', track)}
        >
            {block.type === 'midi' ? this.renderNotes(block) : this.renderPulses(block)}
            {this.renderLine(block, track)}
            <span className={'fx-show-block-title'}>{title}</span>
            <span className={'fx-show-block-details'}>{missing ? tr('File is missing') : details}</span>
            <i className={'fx-show-edge'} {...this.dragHandlers(block, 'start', track)}/>
            <i className={'fx-show-edge end'} {...this.dragHandlers(block, 'end', track)}/>
        </div>;
    }

    private renderLine(block: ShowBlock, track: number) {
        const {line, maxBPS, maxOntime, scale} = this.props;
        return line && hasParameter(block, line) && <CurveLine
            key={line}
            ref={(element) => element ? this.lines.set(block.id, element) : this.lines.delete(block.id)}
            block={block}
            parameter={line}
            scale={scale}
            maxOntime={maxOntime}
            maxBPS={maxBPS}
            select={() => this.props.select([block.id])}
            change={(changes, key) =>
                this.props.change(changeBlock(this.blocksOf(track), block.id, changes), key, track)}
            snapTime={(time) => roundTime(snap(time, [this.position, this.toGrid(time)], SNAP_PX / scale))}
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
        const song = songFor(this.props.getSong(block.filename), block);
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

    private dragHandlers(block: ShowBlock, part: DragPart, track: number) {
        return {
            onPointerDown: (ev: React.PointerEvent<HTMLElement>) => {
                // With these keys the track selects several blocks
                if (ev.button !== 0 || this.isAdding(ev)) {
                    return;
                }
                ev.stopPropagation();
                ev.currentTarget.setPointerCapture(ev.pointerId);
                const {selectedIDs} = this.props;
                const ids = part === 'all' && selectedIDs.includes(block.id) ? selectedIDs : [block.id];
                this.props.select(ids);
                this.drag = {
                    blocks: this.blocksOf(track),
                    id: block.id,
                    ids,
                    key: 'drag' + (++this.dragCount),
                    moved: false,
                    part,
                    track,
                    startX: ev.clientX + this.scrollRef.current.scrollLeft,
                    startY: ev.clientY,
                };
            },
            onPointerMove: (ev: React.PointerEvent<HTMLElement>) => {
                if (this.drag && ev.currentTarget.hasPointerCapture(ev.pointerId)) {
                    ev.stopPropagation();
                    this.onDrag(ev.clientX + this.scrollRef.current.scrollLeft, ev.clientX, ev.clientY, ev.altKey);
                }
            },
            onPointerUp: () => {
                const drag = this.drag;
                this.drag = undefined;
                if (drag && !drag.moved) {
                    this.props.select([block.id]);
                } else if (drag && this.state.dropTrack !== undefined) {
                    this.props.transfer(drag.track, this.state.dropTrack, drag.ids, drag.shift, drag.key);
                }
                this.setState({dropTrack: undefined});
            },
            onPointerCancel: () => {
                this.drag = undefined;
                this.setState({dropTrack: undefined});
            },
        };
    }

    // The track of the coil at this place of the screen
    private trackAt(x: number, y: number): number | undefined {
        const row = document.elementsFromPoint(x, y).find((element) => element.hasAttribute('data-track'));
        return row && Number(row.getAttribute('data-track'));
    }

    private onDrag(x: number, clientX: number, clientY: number, free: boolean) {
        const drag = this.drag;
        const {scale} = this.props;
        if (!drag.moved && Math.hypot(x - drag.startX, clientY - drag.startY) < DRAG_THRESHOLD_PX) {
            return;
        }
        drag.moved = true;
        const block = drag.blocks.find(({id}) => id === drag.id);
        const delta = (x - drag.startX) / scale;
        const targets = free ? [] : this.getSnapTargets(drag);
        const tolerance = SNAP_PX / scale;
        let result: ShowBlock[];
        const over = drag.part === 'all' ? this.trackAt(clientX, clientY) : undefined;
        const dropTrack = over === drag.track ? undefined : over;
        if (dropTrack !== this.state.dropTrack) {
            this.setState({dropTrack});
        }
        if (dropTrack !== undefined) {
            const first = drag.blocks.find(({id}) => drag.ids.includes(id));
            drag.shift = this.snapTime(first.start + delta, targets, free) - first.start;
            // Its own track is as before until the button is released
            this.props.change(drag.blocks, drag.key, drag.track);
            return;
        }
        if (drag.part === 'start') {
            result = trimStart(drag.blocks, drag.id, this.snapTime(block.start + delta, targets, free));
        } else if (drag.part === 'end') {
            const end = this.snapTime(blockEnd(block) + delta, targets, free);
            result = changeBlock(drag.blocks, drag.id, {duration: end - block.start});
        } else {
            // Either edge can snap, whichever is closer to something
            const group = drag.blocks.filter(({id}) => drag.ids.includes(id));
            const start = group[0].start + delta;
            const end = blockEnd(group[group.length - 1]) + delta;
            const startShift = snap(start, targets, tolerance) - start;
            const endShift = snap(end, targets, tolerance) - end;
            const useEnd = startShift === 0 || (endShift !== 0 && Math.abs(endShift) < Math.abs(startShift));
            const move = this.props.ripple ? rippleMove : moveBlocks;
            const atEdge = targets.some((target) =>
                Math.abs(target - start) < tolerance || Math.abs(target - end) < tolerance);
            const shift = atEdge || free ? (useEnd ? endShift : startShift) : this.toGrid(start) - start;
            result = move(drag.blocks, drag.ids, delta + shift);
        }
        this.props.change(result, drag.key, drag.track);
    }

    /** The closest line of the grid, or the time itself if it is off. */
    private toGrid(time: number): number {
        const step = this.gridSeconds;
        return step ? Math.round(time / step) * step : time;
    }

    /** Edges of other blocks come first, everything else goes to the grid. */
    private snapTime(time: number, targets: number[], free: boolean): number {
        const tolerance = SNAP_PX / this.props.scale;
        if (free) {
            return time;
        } else if (targets.some((target) => Math.abs(target - time) < tolerance)) {
            return snap(time, targets, tolerance);
        } else {
            return this.toGrid(time);
        }
    }

    private getSnapTargets(drag: Drag): number[] {
        const targets = [0, this.position];
        // Those that move along are no targets
        const firstMoved = this.props.ripple && drag.part === 'all' ?
            drag.blocks.find(({id}) => drag.ids.includes(id)).start : Infinity;
        for (const block of drag.blocks) {
            if (!drag.ids.includes(block.id) && block.start < firstMoved) {
                targets.push(block.start, blockEnd(block));
            }
        }
        return targets;
    }

    private isAdding(ev: React.PointerEvent) {
        return ev.shiftKey || ev.ctrlKey || ev.metaKey;
    }

    private timeAt(clientX: number) {
        const element = this.scrollRef.current;
        return (clientX - element.getBoundingClientRect().left - element.clientLeft + element.scrollLeft) /
            this.props.scale;
    }

    private startBox(ev: React.PointerEvent<HTMLElement>, track: number) {
        if (ev.button !== 0 || (ev.target !== ev.currentTarget && !this.isAdding(ev))) {
            return;
        }
        ev.currentTarget.setPointerCapture(ev.pointerId);
        const {left, top} = ev.currentTarget.getBoundingClientRect();
        this.boxStart = {
            keep: this.isAdding(ev) ? this.props.selectedIDs : [],
            x: ev.clientX - left,
            y: ev.clientY - top,
        };
    }

    private drawBox(ev: React.PointerEvent<HTMLElement>, track: number) {
        if (!this.boxStart || !ev.currentTarget.hasPointerCapture(ev.pointerId)) {
            return;
        }
        const {keep, x, y} = this.boxStart;
        const {height, left, top, width} = ev.currentTarget.getBoundingClientRect();
        const x2 = Math.max(0, Math.min(width, ev.clientX - left));
        const y2 = Math.max(0, Math.min(height, ev.clientY - top));
        if (!this.state.box && Math.hypot(x2 - x, y2 - y) < DRAG_THRESHOLD_PX) {
            return;
        }
        this.setState({box: {x1: x, x2, y1: y, y2}});
        const from = Math.min(x, x2) / this.props.scale;
        const to = Math.max(x, x2) / this.props.scale;
        // The blocks are as high as the track
        this.props.select(this.blocksOf(track).filter((block) =>
            keep.includes(block.id) || (block.start < to && blockEnd(block) > from)).map(({id}) => id));
    }

    private endBox(ev: React.PointerEvent<HTMLElement>, track: number) {
        if (!this.boxStart || this.state.box) {
            return;
        }
        // Just a click
        if (this.isAdding(ev)) {
            const time = this.timeAt(ev.clientX);
            const {keep} = this.boxStart;
            const hit = this.blocksOf(track).find((block) => block.start <= time && time < blockEnd(block));
            if (hit) {
                this.props.select(keep.includes(hit.id) ? keep.filter((id) => id !== hit.id) : [...keep, hit.id]);
            }
        } else {
            this.props.select([]);
            this.seekTo(ev);
        }
    }

    private openMenu(ev: React.MouseEvent<HTMLElement>, track: number) {
        if (ev.target === ev.currentTarget) {
            ev.preventDefault();
            const gap = gapAt(this.blocksOf(track), this.timeAt(ev.clientX));
            this.setState({menu: {gap, time: this.snappedTimeAt(ev), track, x: ev.clientX, y: ev.clientY}});
        }
    }

    private readonly closeMenu = () => this.setState({menu: undefined});

    private seekTo(ev: React.PointerEvent) {
        this.props.seek(this.snappedTimeAt(ev));
    }

    private snappedTimeAt(ev: React.MouseEvent) {
        const time = this.timeAt(ev.clientX);
        const edges: number[] = [0];
        this.props.tracks.forEach(({blocks}) => blocks.forEach((block) => edges.push(block.start, blockEnd(block))));
        return Math.max(0, this.snapTime(time, edges, ev.altKey));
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
