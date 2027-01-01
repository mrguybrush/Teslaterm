import React from "react";
import {Button, Form, Modal} from "react-bootstrap";
import {
    ArrowClockwise,
    ArrowCounterclockwise,
    ArrowsAngleExpand,
    Magnet,
    PauseFill,
    PlayFill,
    StopFill,
    SkipStartFill,
    Trash,
    ZoomIn,
    ZoomOut,
} from "react-bootstrap-icons";
import {TextKey, tr} from "../../../common/i18n";
import {
    cleanNotes,
    copyNotesTo,
    EditNote,
    MIN_NOTE_BEATS,
    moveNotes,
    newNoteID,
    quantizeNotes,
    readNotes,
    resizeNotes,
    TempoMap,
    writeSong,
} from "../../../common/MidiEditing";
import {MidiSong, parseMidiSong} from "../../../common/MidiSong";
import {ShowPlayer} from "../../../common/ShowPlayer";
import {MidiBlock} from "../../../common/ShowTypes";
import {CoilSynth} from "../../audio/CoilSynth";
import {ShowPreviewOutput} from "../../audio/ShowPreviewOutput";
import {NumberField} from "../../ui/NumberField";
import {Remembered} from "../../ui/Remembered";
import {formatTime, songName} from "./ShowFormat";

export interface NoteEditorProps {
    block: MidiBlock;
    song: MidiSong;
    maxOntime: number;
    saving: boolean;
    error?: string;
    // Takes the new file, the editor stays open until it is stored
    save: (bytes: Uint8Array) => any;
    close: () => any;
}

interface NoteEditorState {
    notes: EditNote[];
    selected: Set<number>;
    // Pixels per beat
    scale: number;
    step: number;
    playing: boolean;
    confirmClose: boolean;
}

interface Drag {
    type: 'move' | 'resize' | 'box' | 'seek';
    // Relative to the content, which moves when scrolling
    x: number;
    y: number;
    base: EditNote[];
    ids: Set<number>;
    grabbed?: EditNote;
    moved: boolean;
    x2: number;
    y2: number;
}

const GRIDS: Array<{ step: number, name: TextKey }> = [
    {name: 'Off|grid', step: 0},
    {name: '1/4', step: 1},
    {name: '1/8', step: 1 / 2},
    {name: '1/8 triplet', step: 1 / 3},
    {name: '1/16', step: 1 / 4},
    {name: '1/16 triplet', step: 1 / 6},
    {name: '1/32', step: 1 / 8},
];
const KEYS_PX = 54;
const RULER_PX = 24;
const ROW_PX = 15;
const KEYS = 128;
const EDGE_PX = 6;
const DRAG_THRESHOLD_PX = 3;
const MIN_LINE_PX = 7;
const MIN_SCALE = 3;
const MAX_SCALE = 500;
// Room behind the last note to add more
const TAIL_BEATS = 32;
const AUDITION_MS = 220;
const MAX_STEPS = 200;
const BLACK_KEYS = new Set([1, 3, 6, 8, 10]);
const NOTE_NAMES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];

const gridStep = new Remembered('flux-notes-grid', (stored) =>
    GRIDS.some(({step}) => step === stored) ? stored as number : 1 / 4);
let clipboard: EditNote[] = [];
// The editor disappears with the connection to the coil. What was not saved can still be opened afterward.
let draft: { key: string, original: EditNote[], notes: EditNote[] } | undefined;

function noteName(note: number) {
    return NOTE_NAMES[note % 12] + (Math.floor(note / 12) - 1);
}

/** Piano roll for the file of a MIDI block. */
export class NoteEditor extends React.Component<NoteEditorProps, NoteEditorState> {
    private readonly map: TempoMap;
    private readonly original: EditNote[];
    private readonly draftKey: string;
    private readonly scrollRef = React.createRef<HTMLDivElement>();
    private readonly canvasRef = React.createRef<HTMLCanvasElement>();
    private readonly timeRef = React.createRef<HTMLSpanElement>();
    private readonly synth = new CoilSynth();
    private readonly player: ShowPlayer;
    private past: EditNote[][] = [];
    private future: EditNote[][] = [];
    private drag?: Drag;
    private built?: { notes: EditNote[], song: MidiSong };
    private observer?: ResizeObserver;
    private animation?: number;
    private audition?: ReturnType<typeof setTimeout>;
    // In seconds
    private cursor: number;
    private newLength?: number;
    private zoomCenter?: { beat: number, x: number };

    constructor(props: NoteEditorProps) {
        super(props);
        const {block, song} = props;
        this.map = new TempoMap(song.tempos);
        this.draftKey = `${block.id} ${block.filename}`;
        const kept = draft?.key === this.draftKey ? draft : undefined;
        this.original = kept?.original ?? readNotes(song, this.map);
        if (kept) {
            this.past = [kept.original];
        }
        this.cursor = block.offset;
        this.state = {
            confirmClose: false, notes: kept?.notes ?? this.original, playing: false, scale: 40, selected: new Set(),
            step: gridStep.value,
        };
        this.player = new ShowPlayer(
            this.previewShow(song.duration), [new ShowPreviewOutput(() => this.props.maxOntime)], () => this.song,
        );
    }

    public componentDidMount() {
        // Not in the constructor: React may unmount and mount again, and unmounting removes it
        this.player.onChange = () => {
            const {position, state} = this.player;
            if (state !== 'playing') {
                this.cursor = state === 'stopped' ? 0 : position;
            }
            this.setState({playing: state === 'playing'});
        };
        window.addEventListener('keydown', this.onKeyDown);
        const element = this.scrollRef.current;
        element.addEventListener('wheel', this.onWheel, {passive: false});
        this.observer = new ResizeObserver(() => this.draw());
        this.observer.observe(element);
        this.showBlock();
        this.canvasRef.current.focus({preventScroll: true});
    }

    public componentDidUpdate(_: NoteEditorProps, old: NoteEditorState) {
        const element = this.scrollRef.current;
        if (old.scale !== this.state.scale) {
            const x = this.zoomCenter?.x ?? (element.clientWidth - KEYS_PX) / 2;
            const beat = this.zoomCenter?.beat ?? (element.scrollLeft + x) / old.scale;
            element.scrollLeft = beat * this.state.scale - x;
            this.zoomCenter = undefined;
        }
        this.draw();
    }

    public componentWillUnmount() {
        window.removeEventListener('keydown', this.onKeyDown);
        this.scrollRef.current?.removeEventListener('wheel', this.onWheel);
        this.observer?.disconnect();
        cancelAnimationFrame(this.animation);
        clearTimeout(this.audition);
        this.synth.stopAll();
        this.player.onChange = () => undefined;
        this.player.stop();
    }

    public render() {
        const {confirmClose, notes, playing, scale, selected, step} = this.state;
        const {block, error, saving} = this.props;
        const chosen = notes.filter(({id}) => selected.has(id));
        return <Modal
            show={true}
            animation={false}
            keyboard={false}
            backdrop={'static'}
            dialogClassName={'fx-notes-dialog'}
            onHide={this.requestClose}
        >
            <Modal.Header closeLabel={tr('Close')} closeButton>
                <Modal.Title>{tr('Edit notes: {name}', {name: songName(block.filename)})}</Modal.Title>
            </Modal.Header>
            <Modal.Body>
                <div className={'fx-show-toolbar'}>
                    <div className={'fx-show-group'}>
                        {this.button(tr('To the start (Home)'), <SkipStartFill/>, () => this.seek(0))}
                        <button
                            type={'button'}
                            className={'fx-icon-btn fx-show-play'}
                            title={playing ? tr('Pause (Space)') : tr('Play (Space)')}
                            aria-label={playing ? tr('Pause') : tr('Play')}
                            onClick={() => this.togglePlay()}
                        >{playing ? <PauseFill/> : <PlayFill/>}</button>
                        {this.button(tr('Stop'), <StopFill/>, () => this.stopPlaying())}
                        <span className={'fx-show-time'}><span ref={this.timeRef}>0:00.0</span></span>
                    </div>
                    <div className={'fx-show-group'}>
                        {this.button(
                            tr('Undo (Ctrl+Z)'), <ArrowCounterclockwise/>, () => this.undo(), this.past.length === 0,
                        )}
                        {this.button(
                            tr('Redo (Ctrl+Y)'), <ArrowClockwise/>, () => this.redo(), this.future.length === 0,
                        )}
                    </div>
                    <label className={'fx-show-time-field'}>
                        {tr('Grid')}
                        <Form.Select size={'sm'} value={step} onChange={(ev) => this.setStep(+ev.target.value)}>
                            {GRIDS.map((grid) => <option key={grid.step} value={grid.step}>{tr(grid.name)}</option>)}
                        </Form.Select>
                    </label>
                    <Button
                        size={'sm'}
                        variant={'secondary'}
                        disabled={step === 0 || notes.length === 0}
                        title={tr(
                            'Moves the starts of the selected notes onto the grid, or of all if none is selected',
                        )}
                        onClick={() => this.quantize()}
                    ><Magnet/> {tr('Quantize (Q)')}</Button>
                    {chosen.length > 0 && <label className={'fx-show-time-field'}>
                        {tr('Velocity')}
                        <NumberField
                            key={chosen[0].id}
                            label={tr('Velocity')}
                            value={chosen[0].velocity}
                            min={1}
                            max={127}
                            disabled={false}
                            onCommit={(velocity) => this.commit(notes.map((note) =>
                                selected.has(note.id) ? {...note, velocity} : note))}
                        />
                    </label>}
                    {chosen.length > 0 &&
                        this.button(tr('Delete notes (Del)'), <Trash/>, () => this.remove())}
                    <div className={'fx-show-group fx-notes-zoom'}>
                        {this.button(tr('Zoom out'), <ZoomOut/>, () => this.zoom(1 / 1.5))}
                        {this.button(tr('Zoom in (Ctrl+mouse wheel)'), <ZoomIn/>, () => this.zoom(1.5))}
                        {this.button(tr('See the whole block'), <ArrowsAngleExpand/>, () => this.showBlock())}
                    </div>
                </div>
                <div className={'fx-notes-scroll'} ref={this.scrollRef} onScroll={() => this.draw()}>
                    <div
                        className={'fx-notes-content'}
                        style={{height: KEYS * ROW_PX + RULER_PX, width: this.totalBeats * scale + KEYS_PX}}
                    >
                        <canvas
                            ref={this.canvasRef}
                            tabIndex={0}
                            aria-label={tr('{count} notes, {selected} selected', {
                                count: notes.length, selected: chosen.length,
                            })}
                            onPointerDown={this.onPointerDown}
                            onPointerMove={this.onPointerMove}
                            onPointerUp={this.onPointerUp}
                            onLostPointerCapture={this.endDrag}
                            onDoubleClick={this.onDoubleClick}
                        />
                    </div>
                </div>
            </Modal.Body>
            <Modal.Footer>
                {confirmClose ? <>
                    <p role={'alert'}>{tr('Discard the changed notes?')}</p>
                    <Button variant={'secondary'} onClick={() => this.setState({confirmClose: false})}>
                        {tr('Continue editing')}
                    </Button>
                    <Button variant={'danger'} autoFocus={true} onClick={this.discard}>{tr('Discard')}</Button>
                </> : <>
                    <p role={error ? 'alert' : undefined} className={error ? 'error' : undefined}>{
                        error ? tr('Saving failed: {error}', {error}) : chosen.length > 0 ?
                            tr('{count} selected. Arrow keys move, Ctrl+C and Ctrl+V copy, Del deletes.', {
                                count: chosen.length,
                            }) :
                            tr('Double-click adds or deletes a note. Drag to move, drag the end to change the length.')
                    }</p>
                    <Button variant={'secondary'} onClick={this.requestClose}>{tr('Cancel')}</Button>
                    <Button
                        disabled={saving || !this.isChanged}
                        title={tr('Saves a copy in the MIDI archive, the original stays as it is')}
                        onClick={() => this.save()}
                    >{tr('Save as copy')}</Button>
                </>}
            </Modal.Footer>
        </Modal>;
    }

    private button(title: string, icon: React.ReactNode, onClick: () => any, disabled: boolean = false) {
        return <button
            type={'button'}
            className={'fx-icon-btn small'}
            title={title}
            aria-label={title}
            disabled={disabled}
            onClick={onClick}
        >{icon}</button>;
    }

    private get isChanged() {
        return this.state.notes !== this.original;
    }

    private get bytes() {
        return writeSong(this.props.song, this.map, this.state.notes);
    }

    // As it will be after saving
    private get song(): MidiSong {
        const {notes} = this.state;
        if (this.built?.notes !== notes) {
            this.built = {notes, song: parseMidiSong(this.bytes)};
        }
        return this.built.song;
    }

    private get totalBeats() {
        const end = this.state.notes.reduce((max, {length, start}) => Math.max(max, start + length), 0);
        return Math.max(end, this.map.toBeats(this.props.song.duration)) + TAIL_BEATS;
    }

    private get position() {
        return this.state.playing ? this.player.position : this.cursor;
    }

    private previewShow(duration: number) {
        const {block} = this.props;
        return {
            id: 'notes',
            name: '',
            tracks: [{
                blocks: [{...block, curves: undefined, duration, fileDuration: duration, offset: 0, start: 0}],
                id: 'notes',
                power: 1,
            }],
            version: 1 as const,
        };
    }

    // --- Editing ---

    private commit(notes: EditNote[], before: EditNote[] = this.state.notes, selected = this.state.selected) {
        this.past = [...this.past, before].slice(-MAX_STEPS);
        this.future = [];
        this.show(cleanNotes(notes), selected);
    }

    private show(notes: EditNote[], selected = this.state.selected) {
        draft = notes === this.original ? undefined : {key: this.draftKey, notes, original: this.original};
        const present = new Set(notes.map(({id}) => id));
        this.setState({
            confirmClose: false, notes, selected: new Set([...selected].filter((id) => present.has(id))),
        }, () => {
            this.player.setShow(this.previewShow(this.song.duration));
            if (this.state.playing) {
                // Starts the block again, now with the new notes
                this.player.seek(this.player.position);
            }
        });
    }

    private undo() {
        if (this.past.length > 0) {
            this.future.push(this.state.notes);
            this.show(this.past.pop());
        }
    }

    private redo() {
        if (this.future.length > 0) {
            this.past.push(this.state.notes);
            this.show(this.future.pop());
        }
    }

    private remove() {
        const {notes, selected} = this.state;
        if (selected.size > 0) {
            this.commit(notes.filter(({id}) => !selected.has(id)));
        }
    }

    private add(added: EditNote[]) {
        this.commit([...this.state.notes, ...added], undefined, new Set(added.map(({id}) => id)));
    }

    private get chosen() {
        return this.state.notes.filter(({id}) => this.state.selected.has(id));
    }

    private copy() {
        if (this.chosen.length > 0) {
            clipboard = this.chosen;
        }
    }

    // The next copy goes right behind, in whole steps so that it stays on the beat
    private paste(notes: EditNote[], beat: number) {
        if (notes.length > 0) {
            const added = copyNotesTo(notes, beat);
            this.add(added);
            this.cursor = this.map.toSeconds(this.snapUp(Math.max(...added.map(({length, start}) => start + length))));
        }
    }

    private duplicate() {
        const notes = this.chosen;
        if (notes.length > 0) {
            const start = Math.min(...notes.map((note) => note.start));
            const end = Math.max(...notes.map((note) => note.start + note.length));
            this.add(copyNotesTo(notes, start + this.snapUp(end - start)));
        }
    }

    private quantize() {
        const {notes, selected, step} = this.state;
        if (step > 0 && notes.length > 0) {
            this.commit(quantizeNotes(notes, selected.size > 0 ? selected : new Set(notes.map(({id}) => id)), step));
        }
    }

    private nudge(beats: number, semitones: number) {
        const {notes, selected} = this.state;
        if (selected.size > 0) {
            this.commit(moveNotes(notes, selected, beats, semitones));
            if (semitones !== 0) {
                this.play(moveNotes(notes, selected, beats, semitones).find(({id}) => selected.has(id)).note);
            }
        }
    }

    private snap(beat: number, free: boolean) {
        const {step} = this.state;
        return step === 0 || free ? beat : Math.round(beat / step) * step;
    }

    private snapUp(beat: number) {
        const {step} = this.state;
        return step === 0 ? beat : Math.ceil(beat / step - 0.01) * step;
    }

    private setStep(step: number) {
        gridStep.set(step);
        this.newLength = undefined;
        this.setState({step});
    }

    // --- Closing ---

    private save() {
        if (this.isChanged && !this.props.saving) {
            this.player.pause();
            this.props.save(this.bytes);
        }
    }

    private readonly requestClose = () => {
        if (this.isChanged) {
            this.setState({confirmClose: true});
        } else {
            this.props.close();
        }
    }

    private readonly discard = () => {
        draft = undefined;
        this.props.close();
    }

    // --- Playing ---

    private togglePlay() {
        if (this.state.playing) {
            this.player.pause();
        } else {
            this.player.play(this.cursor >= this.song.duration - 0.01 ? 0 : this.cursor);
            this.animate();
        }
    }

    // Also silences what was played by clicking on notes and keys
    private stopPlaying() {
        this.player.stop();
        this.synth.stopAll();
        this.seek(0);
    }

    private seek(seconds: number) {
        this.cursor = Math.max(0, seconds);
        if (this.state.playing) {
            this.player.seek(this.cursor);
        }
        if (seconds === 0) {
            this.scrollRef.current.scrollLeft = 0;
        }
        this.draw();
    }

    private readonly animate = () => {
        cancelAnimationFrame(this.animation);
        if (this.player.state === 'playing') {
            const element = this.scrollRef.current;
            const x = this.map.toBeats(this.player.position) * this.state.scale;
            const width = element.clientWidth - KEYS_PX;
            if (!this.drag && (x < element.scrollLeft || x > element.scrollLeft + width - 24)) {
                element.scrollLeft = Math.max(0, x - 48);
            }
            this.draw();
            this.animation = requestAnimationFrame(this.animate);
        }
    }

    // A short sample of a note that was clicked or moved to another key
    private play(note: number) {
        clearTimeout(this.audition);
        this.synth.noteOn('audition', note, 0.7);
        this.audition = setTimeout(() => this.synth.noteOff('audition'), AUDITION_MS);
    }

    // --- View ---

    private zoom(factor: number) {
        this.setState(({scale}) => ({scale: Math.max(MIN_SCALE, Math.min(MAX_SCALE, scale * factor))}));
    }

    /** The part of the file which the block plays. */
    private showBlock() {
        const {block} = this.props;
        const element = this.scrollRef.current;
        const start = this.map.toBeats(block.offset);
        const beats = Math.max(4, this.map.toBeats(block.offset + block.duration) - start);
        const width = element.clientWidth - KEYS_PX - 20;
        const scale = Math.max(MIN_SCALE, Math.min(120, width / beats));
        this.zoomCenter = {beat: start, x: 0};
        this.setState({scale});
        const notes = this.state.notes.filter((note) => note.start >= start - 0.01 && note.start < start + beats);
        const keys = (notes.length > 0 ? notes : this.state.notes).map(({note}) => note);
        element.scrollTop = (KEYS - this.findCenter(keys) - 0.5) * ROW_PX - (element.clientHeight - RULER_PX) / 2;
        if (scale === this.state.scale) {
            element.scrollLeft = start * scale;
            this.zoomCenter = undefined;
        }
    }

    /** If they do not fit all at once, the view goes where most of them are. */
    private findCenter(keys: number[]) {
        const rows = Math.max(1, Math.floor((this.scrollRef.current.clientHeight - RULER_PX) / ROW_PX) - 1);
        let best: number[] = [];
        for (let lowest = 0; lowest < KEYS; ++lowest) {
            const visible = keys.filter((key) => key >= lowest && key < lowest + rows);
            if (visible.length > best.length) {
                best = visible;
            }
        }
        return best.length === 0 ? 60 :
            (best.reduce((a, b) => Math.max(a, b)) + best.reduce((a, b) => Math.min(a, b))) / 2;
    }

    private draw() {
        const canvas = this.canvasRef.current;
        const element = this.scrollRef.current;
        if (!canvas || !element) {
            return;
        }
        const width = element.clientWidth;
        const height = element.clientHeight;
        const ratio = window.devicePixelRatio;
        if (canvas.width !== Math.round(width * ratio) || canvas.height !== Math.round(height * ratio)) {
            canvas.width = Math.round(width * ratio);
            canvas.height = Math.round(height * ratio);
            canvas.style.width = `${width}px`;
            canvas.style.height = `${height}px`;
        }
        const style = getComputedStyle(canvas);
        const color = (name: string) => style.getPropertyValue('--' + name).trim();
        const ctx = canvas.getContext('2d');
        ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
        ctx.fillStyle = color('bg');
        ctx.fillRect(0, 0, width, height);
        const {notes, scale, selected} = this.state;
        const left = element.scrollLeft - KEYS_PX;
        const top = element.scrollTop - RULER_PX;
        const xOf = (beat: number) => beat * scale - left;
        const yOf = (note: number) => (KEYS - 1 - note) * ROW_PX - top;

        // Rows like the keys they belong to
        for (let note = 0; note < KEYS; ++note) {
            const y = yOf(note);
            if (y > height || y < -ROW_PX) {
                continue;
            }
            if (BLACK_KEYS.has(note % 12)) {
                ctx.fillStyle = color('raise');
                ctx.fillRect(KEYS_PX, y, width, ROW_PX);
            }
            ctx.fillStyle = color(note % 12 === 0 ? 'line-strong' : 'line');
            ctx.fillRect(KEYS_PX, y + ROW_PX - 1, width, 1);
        }
        this.drawGrid(ctx, xOf, width, height, color);

        // What the block does not play
        const {block} = this.props;
        const from = xOf(this.map.toBeats(block.offset));
        const atEnd = block.offset + block.duration >= block.fileDuration - 0.002;
        const to = atEnd ? width : xOf(this.map.toBeats(block.offset + block.duration));
        ctx.globalAlpha = 0.6;
        ctx.fillStyle = color('bg');
        ctx.fillRect(KEYS_PX, RULER_PX, Math.max(0, from - KEYS_PX), height);
        ctx.fillRect(Math.max(KEYS_PX, to), RULER_PX, width, height);
        ctx.globalAlpha = 1;

        ctx.save();
        ctx.beginPath();
        ctx.rect(KEYS_PX, RULER_PX, width, height);
        ctx.clip();
        ctx.font = `600 10px ${style.fontFamily}`;
        ctx.textBaseline = 'middle';
        for (const {id, length, note, start, velocity} of notes) {
            const x = xOf(start);
            const y = yOf(note);
            const w = Math.max(3, length * scale - 1);
            if (x > width || x + w < KEYS_PX || y > height || y < -ROW_PX) {
                continue;
            }
            const isSelected = selected.has(id);
            ctx.fillStyle = color(isSelected ? 'copper' : 'patina');
            ctx.globalAlpha = 0.4 + 0.6 * velocity / 127;
            ctx.fillRect(x, y + 1, w, ROW_PX - 3);
            ctx.globalAlpha = 1;
            if (isSelected) {
                ctx.strokeStyle = color('ink');
                ctx.strokeRect(x + .5, y + 1.5, w - 1, ROW_PX - 4);
            }
            if (w > 26) {
                ctx.fillStyle = color('bg');
                ctx.fillText(noteName(note), x + 4, y + ROW_PX / 2);
            }
        }
        if (this.drag?.type === 'box' && this.drag.moved) {
            const {x, x2, y, y2} = this.drag;
            ctx.fillStyle = color('ink');
            ctx.strokeStyle = color('ink');
            ctx.globalAlpha = 0.14;
            ctx.fillRect(Math.min(x, x2) - left, Math.min(y, y2) - top, Math.abs(x2 - x), Math.abs(y2 - y));
            ctx.globalAlpha = 1;
            ctx.strokeRect(Math.min(x, x2) - left, Math.min(y, y2) - top, Math.abs(x2 - x), Math.abs(y2 - y));
        }
        ctx.restore();

        const playhead = xOf(this.map.toBeats(this.position));
        if (playhead >= KEYS_PX - 1) {
            ctx.fillStyle = color('ink');
            ctx.fillRect(playhead - 1, 0, 2, height);
        }
        this.drawKeys(ctx, yOf, height, color, style.fontFamily);
        if (this.timeRef.current) {
            this.timeRef.current.textContent = formatTime(this.position, 1);
        }
    }

    private drawGrid(
        ctx: CanvasRenderingContext2D, xOf: (beat: number) => number, width: number, height: number,
        color: (name: string) => string,
    ) {
        const {scale, step} = this.state;
        const {beatsPerBar} = this.props.song;
        const first = Math.max(0, (KEYS_PX - xOf(0)) / scale);
        const last = (width - xOf(0)) / scale;
        const lines = (distance: number, name: string, from: number) => {
            if (distance * scale < MIN_LINE_PX) {
                return;
            }
            ctx.fillStyle = color(name);
            for (let i = Math.ceil(first / distance - 1e-6); i * distance <= last; ++i) {
                ctx.fillRect(Math.round(xOf(i * distance)), from, 1, height);
            }
        };
        if (step > 0) {
            lines(step, 'line', RULER_PX);
        }
        lines(1, 'line-strong', RULER_PX);
        ctx.fillStyle = color('raise');
        ctx.fillRect(KEYS_PX, 0, width, RULER_PX);
        let bars = 1;
        while (bars * beatsPerBar * scale < 34) {
            bars *= 2;
        }
        lines(bars * beatsPerBar, 'ink-3', 0);
        ctx.fillStyle = color('ink-2');
        ctx.font = `12px ${getComputedStyle(this.canvasRef.current).fontFamily}`;
        ctx.textBaseline = 'middle';
        const labelBeats = bars * beatsPerBar;
        for (let i = Math.floor(first / labelBeats); i * labelBeats <= last; ++i) {
            ctx.fillText(String(i * bars + 1), xOf(i * labelBeats) + 5, RULER_PX / 2);
        }
    }

    private drawKeys(
        ctx: CanvasRenderingContext2D, yOf: (note: number) => number, height: number,
        color: (name: string) => string, font: string,
    ) {
        ctx.fillStyle = color('panel');
        ctx.fillRect(0, 0, KEYS_PX - 1, height);
        ctx.font = `600 11px ${font}`;
        ctx.textBaseline = 'middle';
        for (let note = 0; note < KEYS; ++note) {
            const y = yOf(note);
            if (y > height || y < RULER_PX - ROW_PX) {
                continue;
            }
            const black = BLACK_KEYS.has(note % 12);
            ctx.fillStyle = black ? '#1c2321' : '#e9e6de';
            ctx.fillRect(0, y, black ? KEYS_PX * .62 : KEYS_PX - 2, ROW_PX - 1);
            if (note % 12 === 0) {
                ctx.fillStyle = '#1c2321';
                ctx.fillText(noteName(note), KEYS_PX - 24, y + ROW_PX / 2);
            }
        }
        ctx.fillStyle = color('raise');
        ctx.fillRect(0, 0, KEYS_PX, RULER_PX);
    }

    // --- Mouse ---

    private locate(ev: { clientX: number, clientY: number }) {
        const {left, top} = this.canvasRef.current.getBoundingClientRect();
        const element = this.scrollRef.current;
        const x = ev.clientX - left - KEYS_PX + element.scrollLeft;
        const y = ev.clientY - top - RULER_PX + element.scrollTop;
        return {
            beat: x / this.state.scale,
            inKeys: ev.clientX - left < KEYS_PX,
            inRuler: ev.clientY - top < RULER_PX,
            note: Math.max(0, Math.min(KEYS - 1, KEYS - 1 - Math.floor(y / ROW_PX))),
            x,
            y,
        };
    }

    // The one drawn last is on top
    private hit(ev: { clientX: number, clientY: number }): { note: EditNote, part: 'resize' | 'move' } {
        const {note: key, x} = this.locate(ev);
        const {notes, scale} = this.state;
        for (let i = notes.length - 1; i >= 0; --i) {
            const note = notes[i];
            const start = note.start * scale;
            const width = Math.max(3, note.length * scale);
            if (note.note === key && x >= start - 1 && x <= start + width + 2) {
                // Short notes need to be moved as well
                const edge = Math.min(EDGE_PX, width / 4);
                return {note, part: x > start + width - edge ? 'resize' : 'move'};
            }
        }
        return undefined;
    }

    private readonly onPointerDown = (ev: React.PointerEvent) => {
        if (ev.button !== 0) {
            return;
        }
        const {inKeys, inRuler, note: key, x, y} = this.locate(ev);
        if (inKeys) {
            this.play(key);
            return;
        }
        ev.currentTarget.setPointerCapture(ev.pointerId);
        const adding = ev.shiftKey || ev.ctrlKey || ev.metaKey;
        const {notes, selected} = this.state;
        const start = {base: notes, ids: selected, moved: false, x, x2: x, y, y2: y};
        const hit = this.hit(ev);
        if (inRuler) {
            this.drag = {...start, type: 'seek'};
            this.seek(this.map.toSeconds(Math.max(0, this.snap(x / this.state.scale, ev.altKey))));
        } else if (!hit) {
            this.drag = {...start, ids: adding ? selected : new Set(), type: 'box'};
        } else if (adding) {
            const ids = new Set(selected);
            if (!ids.delete(hit.note.id)) {
                ids.add(hit.note.id);
            }
            this.setState({selected: ids});
        } else {
            const ids = selected.has(hit.note.id) ? selected : new Set([hit.note.id]);
            this.drag = {...start, grabbed: hit.note, ids, type: hit.part};
            this.setState({selected: ids});
            this.play(hit.note.note);
        }
    }

    private readonly onPointerMove = (ev: React.PointerEvent<HTMLCanvasElement>) => {
        const drag = this.drag;
        if (!drag) {
            const hit = this.hit(ev);
            const {inKeys, inRuler} = this.locate(ev);
            ev.currentTarget.style.cursor = inKeys || inRuler ? 'pointer' :
                !hit ? 'crosshair' : hit.part === 'resize' ? 'ew-resize' : 'move';
            return;
        }
        if (drag.type !== 'seek') {
            this.scrollAtEdges(ev);
        }
        const {note: key, x, y} = this.locate(ev);
        if (!drag.moved && Math.hypot(x - drag.x, y - drag.y) < DRAG_THRESHOLD_PX) {
            return;
        }
        drag.moved = true;
        drag.x2 = x;
        drag.y2 = y;
        const {scale} = this.state;
        const delta = (x - drag.x) / scale;
        if (drag.type === 'seek') {
            this.seek(this.map.toSeconds(Math.max(0, this.snap(x / scale, ev.altKey))));
        } else if (drag.type === 'box') {
            const [fromX, toX] = [Math.min(x, drag.x) / scale, Math.max(x, drag.x) / scale];
            const [fromY, toY] = [Math.min(y, drag.y), Math.max(y, drag.y)];
            this.setState({selected: new Set([...drag.ids, ...drag.base.filter((note) => {
                const top = (KEYS - 1 - note.note) * ROW_PX;
                return note.start < toX && note.start + note.length > fromX && top < toY && top + ROW_PX > fromY;
            }).map(({id}) => id)])});
        } else if (drag.type === 'resize') {
            const end = drag.grabbed.start + drag.grabbed.length;
            const length = Math.max(
                this.state.step || MIN_NOTE_BEATS, this.snap(end + delta, ev.altKey) - drag.grabbed.start,
            );
            this.newLength = ev.altKey ? undefined : length;
            this.setState({notes: resizeNotes(drag.base, drag.ids, length - drag.grabbed.length)});
        } else {
            // Moving only up or down must not pull notes to the grid
            const beats = Math.abs(x - drag.x) <= DRAG_THRESHOLD_PX + 1 ? 0 :
                this.snap(drag.grabbed.start + delta, ev.altKey) - drag.grabbed.start;
            const notes = moveNotes(drag.base, drag.ids, beats, key - drag.grabbed.note);
            const now = notes.find(({id}) => id === drag.grabbed.id).note;
            if (now !== this.state.notes.find(({id}) => id === drag.grabbed.id).note) {
                this.play(now);
            }
            this.setState({notes});
        }
    }

    private scrollAtEdges(ev: React.PointerEvent) {
        const element = this.scrollRef.current;
        const {bottom, left, right, top} = this.canvasRef.current.getBoundingClientRect();
        const by = (before: number, after: number) => before > 0 ? -12 : after > 0 ? 12 : 0;
        element.scrollLeft += by(left + KEYS_PX - ev.clientX, ev.clientX - right);
        element.scrollTop += by(top + RULER_PX - ev.clientY, ev.clientY - bottom);
    }

    private readonly onPointerUp = () => {
        const drag = this.drag;
        if (drag?.type === 'box' && !drag.moved) {
            this.setState({selected: drag.ids});
            if (drag.ids.size === 0) {
                this.seek(this.map.toSeconds(Math.max(0, this.snap(drag.x / this.state.scale, false))));
            }
        } else if (drag?.grabbed && !drag.moved) {
            this.setState({selected: new Set([drag.grabbed.id])});
        }
    }

    // Called after every end of a drag, even if it was interrupted
    private readonly endDrag = () => {
        const drag = this.drag;
        this.drag = undefined;
        if (drag?.grabbed && drag.moved) {
            this.commit(this.state.notes, drag.base);
        } else {
            this.draw();
        }
    }

    private readonly onDoubleClick = (ev: React.MouseEvent) => {
        const {beat, inKeys, inRuler, note} = this.locate(ev);
        if (inKeys || inRuler || ev.ctrlKey || ev.shiftKey || ev.metaKey) {
            return;
        }
        const hit = this.hit(ev);
        if (hit) {
            this.commit(this.state.notes.filter((other) => other !== hit.note));
            return;
        }
        const {notes, step} = this.state;
        // The field of the grid that was clicked, not the closest line
        const start = Math.max(0, step === 0 || ev.altKey ? beat : Math.floor(beat / step) * step);
        // Like the others around it
        const like = notes.reduce<EditNote | undefined>((best, other) =>
            !best || Math.abs(other.start - start) < Math.abs(best.start - start) ? other : best, undefined);
        this.add([{
            channel: like?.channel ?? 0,
            id: newNoteID(),
            length: this.newLength ?? (step || 1 / 4),
            note,
            start,
            velocity: like?.velocity ?? 100,
        }]);
        this.play(note);
    }

    private readonly onWheel = (ev: WheelEvent) => {
        const element = this.scrollRef.current;
        if (ev.ctrlKey) {
            ev.preventDefault();
            const x = Math.max(0, ev.clientX - element.getBoundingClientRect().left - KEYS_PX);
            this.zoomCenter = {beat: (element.scrollLeft + x) / this.state.scale, x};
            this.zoom(ev.deltaY < 0 ? 1.25 : 0.8);
        } else if (ev.shiftKey && ev.deltaX === 0) {
            ev.preventDefault();
            element.scrollLeft += ev.deltaY;
        }
    }

    private readonly onKeyDown = (ev: KeyboardEvent) => {
        const target = document.activeElement as HTMLElement | null;
        if (target instanceof HTMLInputElement || target?.tagName === 'SELECT' || ev.defaultPrevented) {
            return;
        }
        const {confirmClose, notes, selected, step} = this.state;
        const width = step || 1 / 16;
        const octave = ev.shiftKey ? 12 : 1;
        const key = ev.key.toLowerCase();
        const action = ev.ctrlKey || ev.metaKey ? {
            a: () => this.setState({selected: new Set(notes.map(({id}) => id))}),
            c: () => this.copy(),
            d: () => this.duplicate(),
            v: () => this.paste(clipboard, this.snap(this.map.toBeats(this.position), false)),
            x: () => {
                this.copy();
                this.remove();
            },
            y: () => this.redo(),
            z: () => ev.shiftKey ? this.redo() : this.undo(),
        }[key] : {
            ' ': () => this.togglePlay(),
            'arrowdown': () => this.nudge(0, -octave),
            'arrowleft': () => this.nudge(-width, 0),
            'arrowright': () => this.nudge(width, 0),
            'arrowup': () => this.nudge(0, octave),
            'backspace': () => this.remove(),
            'delete': () => this.remove(),
            'escape': () => confirmClose ? this.setState({confirmClose: false}) :
                selected.size > 0 ? this.setState({selected: new Set()}) : this.requestClose(),
            'home': () => this.seek(0),
            'q': () => this.quantize(),
        }[key];
        if (action && !this.drag) {
            ev.preventDefault();
            action();
        }
    }
}

/** To be called once the edited notes are stored. */
export function forgetDraft() {
    draft = undefined;
}
