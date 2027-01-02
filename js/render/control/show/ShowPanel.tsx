import React from "react";
import {EXAMPLE_SHOWS} from "../../../common/ExampleShows";
import ReactDOM from "react-dom";
import {Button, Dropdown, Form, Modal} from "react-bootstrap";
import {
    ArrowBarRight,
    ArrowClockwise,
    ArrowCounterclockwise,
    ArrowsAngleExpand,
    ArrowsCollapse,
    ArrowsExpand,
    BoxArrowInDown,
    BoxArrowUp, CloudArrowDown,
    Clipboard,
    FileEarmarkMusic,
    Files,
    LightningCharge,
    MusicNoteBeamed,
    PauseFill,
    Pencil,
    PlayFill,
    PlusLg,
    SkipStartFill,
    Stars,
    StopFill,
    ThreeDots,
    Trash,
    ZoomIn,
    ZoomOut,
} from "react-bootstrap-icons";
import {CoilID} from "../../../common/constants";
import {tr} from "../../../common/i18n";
import {IPC_CONSTANTS_TO_MAIN} from "../../../common/IPCConstantsToMain";
import {getToRenderIPCPerCoil, IPC_CONSTANTS_TO_RENDERER, ISliderState} from "../../../common/IPCConstantsToRenderer";
import {TempoMap} from "../../../common/MidiEditing";
import {MidiLibraryEntry} from "../../../common/MidiPlaylistTypes";
import {getSongParts, MidiSong, parseMidiSong} from "../../../common/MidiSong";
import {ShowPlayer} from "../../../common/ShowPlayer";
import {
    blockEnd,
    AudioClip,
    CurveParameter,
    DEFAULT_TEMPO,
    MIN_BLOCK_SECONDS,
    MAX_POWER,
    MAX_TRACKS,
    MidiBlock,
    newID,
    roundTime,
    Show,
    ShowBlock,
    showLength,
    ShowPlaybackState,
    ShowPlayerState,
    ShowTempo,
    ShowTrack,
} from "../../../common/ShowTypes";
import {CoilSynth} from "../../audio/CoilSynth";
import {followCoil, getAudio, onAudioLoaded, playAudio, stopAudio, stopFollowing} from "../../audio/ShowAudio";
import {AudioInspector, AudioLanes, changeClip} from "./AudioLanes";
import {ShowPreviewOutput} from "../../audio/ShowPreviewOutput";
import {processIPC} from "../../ipc/IPCProvider";
import {TTComponent} from "../../TTComponent";
import {Remembered} from "../../ui/Remembered";
import {PianoMidiRecorder} from "../PianoMidiRecorder";
import {NoteCapture} from "../PianoPanel";
import {SimpleSlider} from "../sliders/SimpleSlider";
import {GRID_STEPS, GridMenu} from "./GridMenu";
import {MidiPicker} from "./MidiPicker";
import {forgetDraft, NoteEditor} from "./NoteEditor";
import {RecordBar, RecordSettings} from "./RecordBar";
import {
    canSplit,
    changeBlock,
    duplicateBlocks,
    insertBlock, insertBlocks,
    moveBlocks,
    pasteBlocks,
    rippleMove,
    ShowHistory,
    splitBlock,
} from "./ShowEditing";
import {curveName, formatTime, songName} from "./ShowFormat";
import {ShowInspector} from "./ShowInspector";
import {ShowTimeline} from "./ShowTimeline";

export interface ShowPanelProps {
    // Which set of sliders gets the power of the show, by default that of the coil
    powerSlot?: string;
    // All which are connected, in the order of their tabs
    coils: CoilID[];
    coil: CoilID;
    disabled: boolean;
    // The sliders are synchronized only when something changes, so the panel needs to know how they are right now
    getSliders: () => ISliderState | undefined;
    // Passes on everything played on the piano, until it is set to undefined
    setCapture: (capture: NoteCapture | undefined) => void;
}

type Dialog = { type: 'rename', name: string } | { type: 'delete' } | { type: 'midi' } |
    { type: 'notes', blockID: string, error?: string, saving?: boolean };

interface ShowPanelState {
    // Not known until the main process has sent them
    shows?: Show[];
    showID?: string;
    selectedIDs: string[];
    activeTrack: number;
    library?: MidiLibraryEntry[];
    sliders?: ISliderState;
    scale: number;
    outputToCoil: boolean;
    playback: ShowPlaybackState;
    // Where playback starts
    cursor: number;
    dialog?: Dialog;
    // MIDI file which was to be inserted, but is damaged
    unreadable?: string;
    recordBarOpen: boolean;
    recording: boolean;
    countIn?: number;
    recordMessage?: string;
    recordSettings: RecordSettings;
    // The value whose line is shown in the blocks
    line?: CurveParameter;
    // Of an audio track, never together with blocks of a coil
    selectedAudio?: string;
}

// The panel only exists while its tab is open. This is kept until the program is closed.
let lastShowID: string | undefined;
let lastLine: CurveParameter | undefined = 'ontime';
let lastRecordSettings: RecordSettings = {bpm: 120, metronome: true};
// Copied blocks, which can also be pasted into another show
let clipboard: ShowBlock[] = [];
// Whether moving a block also moves everything to the right of it
const ripple = new Remembered('flux-show-ripple', (stored) => stored === true);
const gridStep = new Remembered('flux-show-grid', (stored) => GRID_STEPS.find((step) => step === stored) ?? 0);
// In pixels, the height of each track
const trackHeight = new Remembered('flux-show-track-height', (stored) =>
    typeof stored === 'number' && stored >= MIN_TRACK && stored <= MAX_TRACK ? stored : 80);
const histories = new Map<string, ShowHistory>();

const SAVE_DELAY_MS = 400;
const MIN_TRACK = 44;
const MAX_TRACK = 200;
const TRACK_STEP = 18;
const COIL_UPDATE_MS = 100;
const DEFAULT_BLOCK_SECONDS = 5;
const MIN_SCALE = 0.5;
const MAX_SCALE = 400;
const LINES: CurveParameter[] = ['ontime', 'bps', 'volume', 'burstOn', 'burstOff'];
const CHANNELS = IPC_CONSTANTS_TO_MAIN.show;

/** Editor for shows: normal operation and MIDI files one after the other on a timeline. */
export class ShowPanel extends TTComponent<ShowPanelProps, ShowPanelState> {
    private readonly timelineRef = React.createRef<ShowTimeline>();
    private readonly timeRef = React.createRef<HTMLSpanElement>();
    private readonly songs = new Map<string, MidiSong>();
    private readonly requestedSongs = new Set<string>();
    private preview?: ShowPlayer;
    // One for each track, kept as each needs its own audio
    private readonly previewOutputs: ShowPreviewOutput[] = [];
    // Where the running recording goes
    private recordAt?: { track: number, time: number };
    // State of the coil, and when it was received
    private coilState?: ShowPlayerState;
    private coilStateTime = 0;
    private unsaved?: Show;
    private saveTimer?: ReturnType<typeof setTimeout>;
    private coilTimer?: ReturnType<typeof setTimeout>;
    private animation?: number;
    private fittedID?: string;
    private insertWhenLoaded?: string;
    private recorder?: PianoMidiRecorder;
    private waitingForRecording = false;
    // Imported, but their length is not known yet
    private readonly audioToPlace: string[] = [];
    private stopWatchingAudio?: () => void;
    // The file that is being stored at the moment
    private edited?: { blockID: string, showID: string, bytes: Uint8Array };
    private readonly clicks = new CoilSynth();

    constructor(props: ShowPanelProps) {
        super(props);
        this.state = {
            activeTrack: 0, cursor: 0, line: lastLine, outputToCoil: false, playback: 'stopped', recordBarOpen: false,
            recordSettings: lastRecordSettings, recording: false, scale: 40, selectedIDs: [],
            sliders: props.getSliders(),
        };
    }

    // For the visualization, which may be opened at any time
    private powerTimer?: number;

    private sendPower(power: number) {
        processIPC.send(IPC_CONSTANTS_TO_MAIN.visualizer.event, {power, type: 'power'});
    }

    public componentDidMount() {
        this.powerTimer = window.setInterval(() => this.sendPower(this.power), 500);
        this.addIPCListener(IPC_CONSTANTS_TO_RENDERER.show.shows, (shows) => this.onShows(shows));
        this.addIPCListener(IPC_CONSTANTS_TO_RENDERER.show.added, (show) => this.setState((state) => (state.shows ?
            {shows: [...state.shows.filter(({id}) => id !== show.id), show]} : null)));
        this.addIPCListener(IPC_CONSTANTS_TO_RENDERER.show.imported, (show) => {
            // It is stored already, so if this panel was just opened it may be in the list
            const others = (this.state.shows ?? []).filter(({id}) => id !== show.id);
            this.openShow(show.id, [...others, show]);
        });
        this.addIPCListener(IPC_CONSTANTS_TO_RENDERER.show.playerState, (state) => this.onCoilState(state));
        this.addIPCListener(IPC_CONSTANTS_TO_RENDERER.midiPlaylist.library, (library) => this.setState({library}));
        this.addIPCListener(IPC_CONSTANTS_TO_RENDERER.midiPlaylist.previewFile, ({bytes, filename}) => {
            if (this.recordingToPlace === filename) {
                this.songs.set(filename, parseMidiSong(new Uint8Array(bytes)));
                this.placeRecording(filename);
                return;
            }
            try {
                this.songs.set(filename, parseMidiSong(new Uint8Array(bytes)));
                this.forceUpdate();
            } catch (e) {
                console.warn('Failed to read MIDI file', filename, e);
            }
            if (this.insertWhenLoaded === filename) {
                this.addMidiBlock(filename);
            }
        });
        this.addIPCListener(
            getToRenderIPCPerCoil(this.props.coil).sliders.syncSettings, (sliders) => this.setState({sliders}),
        );
        this.addIPCListener(IPC_CONSTANTS_TO_RENDERER.midiPlaylist.recordingSaved, ({error, filename}) => {
            if (this.edited) {
                this.onEditedSaved(filename, error);
            } else if (this.waitingForRecording) {
                this.waitingForRecording = false;
                if (filename) {
                    this.setState({recordMessage: tr('Inserted as "{name}"', {name: songName(filename)})});
                    this.addRecording(filename);
                } else {
                    this.setState({recordMessage: tr('Saving failed: {error}', {error})});
                }
            }
        });
        stopFollowing();
        this.stopWatchingAudio = onAudioLoaded(() => {
            this.placeAudio();
            this.forceUpdate();
        });
        this.addIPCListener(IPC_CONSTANTS_TO_RENDERER.show.audioImported, (names) => {
            this.audioToPlace.push(...names);
            this.placeAudio();
        });
        processIPC.send(CHANNELS.requestShows, undefined);
        processIPC.send(IPC_CONSTANTS_TO_MAIN.midiPlaylist.requestLibrary, undefined);
        window.addEventListener('keydown', this.onKeyDown);
    }

    public componentDidUpdate(old: ShowPanelProps) {
        const show = this.show;
        if (show && this.fittedID !== show.id && this.timelineRef.current) {
            this.fittedID = show.id;
            this.fit();
        }
        this.requestSongs();
        this.showPosition();
        if (this.props.disabled && !old.disabled) {
            this.setState({outputToCoil: false});
        }
    }

    public componentWillUnmount() {
        super.componentWillUnmount();
        window.clearInterval(this.powerTimer);
        // A show which goes on playing keeps its power
        if (this.state.playback !== 'playing') {
            this.sendPower(1);
        }
        window.removeEventListener('keydown', this.onKeyDown);
        cancelAnimationFrame(this.animation);
        this.stopRecording();
        this.endPreview();
        this.stopWatchingAudio?.();
        if (this.coilPlays && this.show) {
            followCoil(this.show, this.coilState, this.coilStateTime, (filename) => this.songs.get(filename));
        } else {
            stopAudio();
        }
        this.save();
        if (this.coilTimer) {
            clearTimeout(this.coilTimer);
            this.sendToCoil();
        }
    }

    public render() {
        const show = this.show;
        return <div className={'fx-show' + (this.state.recording ? ' recording' : '')}>
            {this.state.shows && (show ? <>
                {this.renderToolbar(show)}
                {this.state.recordBarOpen && <RecordBar
                    coil={this.props.coil}
                    settings={this.state.recordSettings}
                    recording={this.state.recording}
                    countIn={this.state.countIn}
                    message={this.state.recordMessage}
                    change={(recordSettings) => {
                        lastRecordSettings = recordSettings;
                        this.setState({recordSettings});
                    }}
                    toggle={() => this.state.recording ? this.stopRecording() : this.startRecording()}
                    close={() => this.setState({recordBarOpen: false, recordMessage: undefined})}
                />}
                <div
                    className={'fx-show-timeline'}
                    // Shrinks and scrolls if there is not enough room
                    style={{
                        flex: `0 1 ${36 + trackHeight.value * (show.tracks.length + (show.audio?.length ?? 0))}px`,
                        // An audio track is to be seen as well
                        minHeight: 36 + trackHeight.value * (show.audio ? 2 : 1),
                    }}
                >
                    <div className={'fx-show-zoom'}>
                        {this.button(tr('Lower tracks'), <ArrowsCollapse/>, () => this.resizeTracks(-TRACK_STEP),
                            trackHeight.value <= MIN_TRACK)}
                        {this.button(tr('Taller tracks'), <ArrowsExpand/>, () => this.resizeTracks(TRACK_STEP),
                            trackHeight.value >= MAX_TRACK)}
                        {this.button(tr('Zoom out'), <ZoomOut/>, () => this.zoom(0.667))}
                        {this.button(tr('Zoom in (Ctrl+mouse wheel)'), <ZoomIn/>, () => this.zoom(1.5))}
                        {this.button(tr('See the whole show'), <ArrowsAngleExpand/>, () => this.fit())}
                    </div>
                    <ShowTimeline
                        ref={this.timelineRef}
                        tracks={show.tracks}
                        trackHeight={trackHeight.value}
                        active={this.trackIndex}
                        activate={(track) => this.activate(track)}
                        toggle={(track, what) => this.commit({...show, tracks: show.tracks.map(
                            (other, i) => i === track ? {...other, [what]: !other[what]} : other,
                        )})}
                        removeTrack={(track) => this.removeTrack(track)}
                        numCoils={this.props.coils.length}
                        setOutput={(track, output) => this.setOutput(track, output)}
                        blocks={this.blocks}
                        selectedIDs={this.state.selectedIDs}
                        ripple={ripple.value}
                        gridStep={gridStep.value}
                        tempo={show.tempo ?? DEFAULT_TEMPO}
                        scale={this.state.scale}
                        maxOntime={this.maxOntime}
                        maxBPS={this.maxBPS}
                        line={this.state.line}
                        power={this.power}
                        getSong={(filename) => this.songs.get(filename)}
                        isMissing={(filename) => this.isMissing(filename)}
                        select={(selectedIDs) => this.setState({selectedAudio: undefined, selectedIDs})}
                        audioEnd={Math.max(0, ...(show.audio ?? []).flatMap((track) => track.clips.map(blockEnd)))}
                        audio={<AudioLanes
                            tracks={show.audio ?? []}
                            height={trackHeight.value}
                            scale={this.state.scale}
                            selectedID={this.state.selectedAudio}
                            select={(selectedAudio) => this.setState({selectedAudio, selectedIDs: []})}
                            change={(audio, key) => this.commit({...this.show, audio}, key, Infinity)}
                            snapTimes={() => [0, this.position, ...this.show.tracks.flatMap(
                                ({blocks}) => blocks.flatMap((block) => [block.start, blockEnd(block)]),
                            )]}
                        />}
                        seek={(time) => this.seek(roundTime(time))}
                        change={(blocks, key, track) => this.changeTrack({blocks}, key, Infinity, track)}
                        transfer={(from, to, ids, shift, key) => this.transfer(from, to, ids, shift, key)}
                        paste={clipboard.length > 0 ? (time) => this.paste(time) : undefined}
                        zoom={(factor) => this.zoom(factor)}
                    />
                </div>
                <Button
                    size={'sm'}
                    variant={'secondary'}
                    className={'fx-show-add-track'}
                    disabled={show.tracks.length >= MAX_TRACKS}
                    onClick={() => this.addTrack()}
                ><PlusLg/> {tr('Track')}</Button>
                {this.renderPower()}
                {this.state.unreadable && <p className={'fx-show-note'} role={'alert'}>
                    {tr('"{name}" could not be read and was not inserted.', {name: this.state.unreadable})}
                </p>}
                {this.selectedClip ? this.renderAudioInspector() : this.renderInspector()}
            </> : <div className={'fx-show-empty'}>
                <p>{
                    tr('A show plays normal operation and MIDI files one after the other, exactly as you arrange them.')
                }</p>
                <div className={'fx-show-empty-actions'}>
                    <Button onClick={() => this.createShow()}><PlusLg/> {tr('New show')}</Button>
                    <Button
                        variant={'secondary'}
                        onClick={() => processIPC.send(CHANNELS.loadExample, EXAMPLE_SHOWS[0].file)}
                    ><Stars/> {tr('Example show')}</Button>
                    <Button
                        variant={'secondary'}
                        onClick={() => processIPC.send(CHANNELS.importFile, undefined)}
                    ><BoxArrowInDown/> {tr('Import show...')}</Button>
                </div>
            </div>)}
            {this.renderDialog()}
        </div>;
    }

    private get show(): Show | undefined {
        return this.state.shows?.find(({id}) => id === this.state.showID);
    }

    private get trackIndex(): number {
        return Math.min(this.state.activeTrack, (this.show?.tracks.length ?? 1) - 1);
    }

    // Of the marked track
    private get blocks(): ShowBlock[] {
        return this.show?.tracks[this.trackIndex].blocks ?? [];
    }

    private get power(): number {
        return this.show?.tracks[this.trackIndex].power ?? 1;
    }

    private get selection(): ShowBlock[] {
        return this.blocks.filter(({id}) => this.state.selectedIDs.includes(id));
    }

    // Only if it is the only one
    private get selected(): ShowBlock | undefined {
        const selection = this.selection;
        return selection.length === 1 ? selection[0] : undefined;
    }

    private get history(): ShowHistory {
        const {showID} = this.state;
        if (!histories.has(showID)) {
            histories.set(showID, new ShowHistory());
        }
        return histories.get(showID);
    }

    private get maxOntime() {
        return this.state.sliders?.maxOntime || 400;
    }

    private get maxBPS() {
        return this.state.sliders?.maxBPS || 1000;
    }

    private get coilPlays() {
        return this.coilState !== undefined && this.coilState.state !== 'stopped';
    }

    private get position(): number {
        if (this.recorder) {
            return this.state.cursor + this.recorder.elapsedSeconds;
        } else if (this.coilPlays) {
            const elapsed = this.coilState.state === 'playing' ? (performance.now() - this.coilStateTime) / 1000 : 0;
            return Math.min(this.coilState.position + elapsed, this.show ? showLength(this.show) : Infinity);
        } else {
            return this.preview?.position ?? this.state.cursor;
        }
    }

    private resizeTracks(change: number) {
        trackHeight.set(Math.min(MAX_TRACK, Math.max(MIN_TRACK, trackHeight.value + change)));
        this.forceUpdate();
    }

    // Next to the other sliders, on the left
    private renderPower() {
        const slot = document.getElementById(`fx-show-power-slot-${this.props.powerSlot ?? this.props.coil}`);
        return slot && ReactDOM.createPortal(
            <div title={tr('Multiplies the ontime of all blocks. The limit of the coil still applies.')}>
                <SimpleSlider
                    title={tr('Show power')}
                    unit={'%'}
                    value={Math.round(this.power * 100)}
                    min={0}
                    max={MAX_POWER * 100}
                    setValue={(percent) => this.changeTrack({power: percent / 100}, 'power')}
                    visuallyEnabled={true}
                    disabled={false}
                />
            </div>,
            slot,
        );
    }

    private renderToolbar(show: Show) {
        const {outputToCoil, playback, shows} = this.state;
        const playing = playback === 'playing';
        return <div className={'fx-show-toolbar'}>
            <div className={'fx-show-group'}>
                <Button size={'sm'} variant={'secondary'} onClick={() => this.addNormalBlock()}>
                    <LightningCharge/> {tr('Normal operation')}
                </Button>
                <Button size={'sm'} variant={'secondary'} onClick={() => this.setState({dialog: {type: 'midi'}})}>
                    <MusicNoteBeamed/> {tr('MIDI file')}
                </Button>
                <Button
                    size={'sm'}
                    variant={'secondary'}
                    title={tr('Record MIDI (R)')}
                    aria-expanded={this.state.recordBarOpen}
                    onClick={() => this.setState({recordBarOpen: !this.state.recordBarOpen, recordMessage: undefined})}
                >
                    <span className={'fx-rec-dot'}/> {tr('Record')}
                </Button>
                <Button
                    size={'sm'}
                    variant={'secondary'}
                    title={tr('Audio for the speakers of this PC, in a track of its own')}
                    onClick={() => processIPC.send(CHANNELS.importAudio, undefined)}
                >
                    <FileEarmarkMusic/> {tr('Audio file')}
                </Button>
            </div>
            <div className={'fx-show-group'}>
                {this.button(
                    tr('Undo (Ctrl+Z)'), <ArrowCounterclockwise/>, () => this.undo(), !this.history.canUndo,
                )}
                {this.button(tr('Redo (Ctrl+Y)'), <ArrowClockwise/>, () => this.redo(), !this.history.canRedo)}
                <button
                    type={'button'}
                    className={'fx-icon-btn small fx-show-ripple'}
                    title={tr('Ripple move (V): moving a block also moves everything to the right of it')}
                    aria-label={tr('Ripple move')}
                    aria-pressed={ripple.value}
                    onClick={() => this.toggleRipple()}
                ><ArrowBarRight/></button>
                <GridMenu
                    step={gridStep.value}
                    tempo={show.tempo ?? DEFAULT_TEMPO}
                    songTempo={this.selectedTempo}
                    setStep={(step) => {
                        gridStep.set(step);
                        this.forceUpdate();
                    }}
                    setTempo={(tempo) => this.commit({...show, tempo}, 'tempo')}
                />
            </div>
            {this.renderLineSelect()}
            <div className={'fx-show-group'}>
                {this.button(tr('To the start (Home)'), <SkipStartFill/>, () => this.seek(0))}
                <button
                    type={'button'}
                    className={'fx-icon-btn fx-show-play'}
                    title={playing ? tr('Pause (Space)') : tr('Play (Space)')}
                    aria-label={playing ? tr('Pause') : tr('Play')}
                    disabled={showLength(show) === 0}
                    onClick={() => this.togglePlay()}
                >{playing ? <PauseFill/> : <PlayFill/>}</button>
                <button
                    type={'button'}
                    className={'fx-icon-btn small fx-show-stop'}
                    title={tr('Stop')}
                    aria-label={tr('Stop')}
                    disabled={playback === 'stopped' && !this.state.recording}
                    onClick={() => this.state.recording ? this.stopRecording() : this.stop()}
                ><StopFill/></button>
                <span className={'fx-show-time'}>
                    <span ref={this.timeRef}>0:00.0</span> / {formatTime(showLength(show), 1)}
                </span>
            </div>
            <Form.Check
                type={'switch'}
                id={'show-output-to-coil'}
                label={tr('Output to coil')}
                checked={outputToCoil}
                disabled={this.props.disabled}
                onChange={(ev) => {
                    this.stop();
                    this.setState({outputToCoil: ev.target.checked});
                }}
            />
            <div className={'fx-show-group fx-show-pick'}>
                <Form.Select
                    size={'sm'}
                    aria-label={tr('Show')}
                    value={show.id}
                    onChange={(ev) => this.openShow(ev.target.value)}
                >
                    {shows.map(({id, name}) => <option key={id} value={id}>{name}</option>)}
                </Form.Select>
                {this.button(tr('New show'), <PlusLg/>, () => this.createShow())}
                {this.button(tr('Rename show'), <Pencil/>, () => this.setState({
                    dialog: {name: show.name, type: 'rename'},
                }))}
                {this.button(tr('Delete show'), <Trash/>, () => this.setState({dialog: {type: 'delete'}}))}
                <Dropdown>
                    <Dropdown.Toggle
                        as={'button'}
                        className={'fx-icon-btn small fx-show-files-toggle'}
                        title={tr('Import and export')}
                        aria-label={tr('Import and export')}
                    ><ThreeDots/></Dropdown.Toggle>
                    <Dropdown.Menu
                        popperConfig={{strategy: 'fixed'}}
                        renderOnMount={true}
                        style={{maxHeight: '60vh', overflowY: 'auto'}}
                    >
                        <Dropdown.Item as={Button} onClick={() => processIPC.send(CHANNELS.importFile, undefined)}>
                            <BoxArrowInDown/> {tr('Import show...')}
                        </Dropdown.Item>
                        <Dropdown.Item as={Button} onClick={() => processIPC.send(CHANNELS.exportFile, show)}>
                            <BoxArrowUp/> {tr('Export show...')}
                        </Dropdown.Item>
                        <Dropdown.Item as={Button} onClick={() => processIPC.send(CHANNELS.fetchOnline, undefined)}>
                            <CloudArrowDown/> {tr('Look for new shows')}
                        </Dropdown.Item>
                        <Dropdown.Divider/>
                        {EXAMPLE_SHOWS.map(({file, title}) => <Dropdown.Item
                            key={file}
                            as={Button}
                            onClick={() => processIPC.send(CHANNELS.loadExample, file)}
                        >
                            <Stars/> {tr(title)}
                        </Dropdown.Item>)}
                    </Dropdown.Menu>
                </Dropdown>
            </div>
        </div>;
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

    private renderLineSelect() {
        return <label
            className={'fx-show-line-select'}
            title={tr('Shows a line in the blocks that changes this value over time. Double-click adds a point.')}
        >
            <span>{tr('Rubber band')}</span>
            <Form.Select
                size={'sm'}
                value={this.state.line ?? ''}
                onChange={(ev) => {
                    lastLine = LINES.find((line) => line === ev.target.value);
                    this.setState({line: lastLine});
                }}
            >
                {LINES.map((line) => <option key={line} value={line}>{curveName(line)}</option>)}
                <option value={''}>{tr('Off|rubber band')}</option>
            </Form.Select>
        </label>;
    }

    private get selectedClip(): AudioClip | undefined {
        return this.show?.audio?.flatMap((track) => track.clips).find(({id}) => id === this.state.selectedAudio);
    }

    private removeClip() {
        const show = this.show;
        this.commit({...show, audio: changeClip(show.audio, this.state.selectedAudio)});
        this.setState({selectedAudio: undefined});
    }

    private renderAudioInspector() {
        const show = this.show;
        const clip = this.selectedClip;
        const track = show.audio.find(({clips}) => clips.includes(clip));
        return <AudioInspector
            key={clip.id}
            clip={clip}
            move={(wanted) => {
                const start = roundTime(Math.max(0, wanted));
                const free = track.clips.every((other) => other === clip ||
                    blockEnd(other) <= start || other.start >= roundTime(start + clip.duration));
                if (free) {
                    const audio = changeClip(show.audio, clip.id, {...clip, start});
                    this.commit({...show, audio: audio.map((other) => (
                        {...other, clips: [...other.clips].sort((a, b) => a.start - b.start)}))});
                }
            }}
            change={(volume) => this.commit(
                {...show, audio: changeClip(show.audio, clip.id, {...clip, volume})}, clip.id + 'volume',
            )}
            remove={() => this.removeClip()}
        />;
    }

    // Each goes to the playhead, into the first audio track with room for it, or into a new one
    private placeAudio() {
        for (const filename of [...this.audioToPlace]) {
            const data = getAudio(filename);
            if (!data || !this.show) {
                continue;
            }
            this.audioToPlace.splice(this.audioToPlace.indexOf(filename), 1);
            if (!data.url) {
                this.setState({unreadable: filename});
                continue;
            }
            const start = roundTime(this.position);
            const duration = roundTime(Math.max(MIN_BLOCK_SECONDS, data.duration));
            const clip: AudioClip = {
                duration, fileDuration: duration, filename, id: newID(), offset: 0, start, volume: 1,
            };
            const audio = [...this.show.audio ?? []];
            const index = audio.findIndex(({clips}) => clips.every(
                (other) => blockEnd(other) <= start || other.start >= roundTime(start + duration),
            ));
            if (index >= 0) {
                audio[index] = {...audio[index], clips: [...audio[index].clips, clip].sort((a, b) => a.start - b.start)};
            } else {
                audio.push({clips: [clip], id: newID()});
            }
            // Not waiting for the state, the next file has to see this one
            this.commit({...this.show, audio});
            this.setState({selectedAudio: clip.id, selectedIDs: [], unreadable: undefined}, () => this.placeAudio());
            return;
        }
    }

    private renderInspector() {
        const block = this.selected;
        const count = this.selection.length;
        if (count > 1) {
            return <section className={'fx-show-inspector'} aria-label={tr('Selected blocks')}>
                <div className={'fx-show-inspector-head'}>
                    <b>{tr('{count} blocks selected', {count})}</b>
                    <span className={'fx-show-note'}>{tr('Drag one of them to move them together.')}</span>
                    <div className={'fx-show-group'}>
                        {this.button(tr('Copy (Ctrl+C)'), <Clipboard/>, () => this.copy())}
                        {this.button(tr('Duplicate (Ctrl+D)'), <Files/>, () => this.duplicate())}
                        {this.button(tr('Delete blocks (Del)'), <Trash/>, () => this.remove())}
                    </div>
                </div>
            </section>;
        } else if (!block) {
            return this.blocks.length > 0 && <p className={'fx-show-note'}>
                {tr('Click a block to change its values. Drag it to move it, drag its edges to change its length.')}
                {this.state.line && ' ' + tr(
                    'Double-click a block to add a point to its line, drag the point to let the value rise and fall.',
                )}
                {' ' + tr('To select several blocks, draw a box around them or click them while holding Ctrl.')}
            </p>;
        }
        return <ShowInspector
            key={block.id}
            block={block}
            maxOntime={this.maxOntime}
            power={this.power}
            maxBPS={this.maxBPS}
            canSplit={canSplit(block, this.position)}
            move={(start) => this.changeBlocks(
                (ripple.value ? rippleMove : moveBlocks)(this.blocks, [block.id], start - block.start),
            )}
            change={(changes) => this.changeBlocks(
                changeBlock(this.blocks, block.id, changes), block.id + Object.keys(changes).join(),
            )}
            split={() => this.split()}
            editNotes={block.type === 'midi' && this.songs.has(block.filename) ? () => this.editNotes() : undefined}
            copy={() => this.copy()}
            duplicate={() => this.duplicate()}
            remove={() => this.remove()}
            speakers={!!this.show.tracks[this.trackIndex].speakers}
            parts={block.type === 'midi' && this.songs.has(block.filename) ?
                getSongParts(this.songs.get(block.filename)) : undefined}
        />;
    }

    private renderDialog() {
        const {dialog} = this.state;
        const show = this.show;
        const close = () => this.setState({dialog: undefined});
        if (dialog?.type === 'midi') {
            return <MidiPicker
                library={this.state.library ?? []}
                pick={({filename}) => this.addMidiBlock(filename)}
                close={close}
            />;
        } else if (dialog?.type === 'notes') {
            const block = this.blocks.find(({id}) => id === dialog.blockID);
            const song = block?.type === 'midi' && this.songs.get(block.filename);
            return block?.type === 'midi' && song && <NoteEditor
                // Undoing could give the block another file
                key={block.filename}
                block={block}
                song={song}
                maxOntime={this.maxOntime}
                saving={dialog.saving}
                error={dialog.error}
                save={(bytes) => this.saveNotes(block, bytes)}
                close={close}
            />;
        } else if (dialog?.type === 'rename') {
            const name = dialog.name.trim();
            const confirm = () => {
                if (name) {
                    this.commit({...show, name});
                    close();
                }
            };
            return <Modal show={true} onHide={close}>
                <Modal.Header closeLabel={tr('Close')} closeButton>
                    <Modal.Title>{tr('Rename show')}</Modal.Title>
                </Modal.Header>
                <Modal.Body>
                    <Form.Control
                        autoFocus={true}
                        aria-label={tr('Name')}
                        value={dialog.name}
                        maxLength={100}
                        onFocus={(ev) => ev.target.select()}
                        onChange={(ev) => this.setState({dialog: {name: ev.target.value, type: 'rename'}})}
                        onKeyDown={(ev) => ev.key === 'Enter' && confirm()}
                    />
                </Modal.Body>
                <Modal.Footer>
                    <Button variant={'secondary'} onClick={close}>{tr('Cancel')}</Button>
                    <Button onClick={confirm} disabled={!name}>{tr('Rename')}</Button>
                </Modal.Footer>
            </Modal>;
        } else if (dialog?.type === 'delete') {
            return <Modal show={true} onHide={close}>
                <Modal.Header closeLabel={tr('Close')} closeButton>
                    <Modal.Title>{tr('Delete show')}</Modal.Title>
                </Modal.Header>
                <Modal.Body>
                    {tr(
                        'Delete "{name}"? This cannot be undone. The MIDI files stay in the archive.',
                        {name: show.name},
                    )}
                </Modal.Body>
                <Modal.Footer>
                    <Button variant={'secondary'} onClick={close}>{tr('Cancel')}</Button>
                    <Button variant={'danger'} autoFocus={true} onClick={() => this.deleteShow(show)}>
                        {tr('Delete')}
                    </Button>
                </Modal.Footer>
            </Modal>;
        } else {
            return undefined;
        }
    }

    // --- Shows ---

    private onShows(shows: Show[]) {
        const wanted = this.coilPlays ? this.coilState.showID : lastShowID;
        const showID = shows.some(({id}) => id === wanted) ? wanted : shows[0]?.id;
        lastShowID = showID;
        this.setState({shows, showID});
    }

    private openShow(showID: string | undefined, shows: Show[] = this.state.shows) {
        this.stop();
        this.save();
        lastShowID = showID;
        stopAudio();
        this.setState({selectedAudio: undefined});
        this.setState({activeTrack: 0, cursor: 0, selectedIDs: [], showID, shows});
    }

    private addShow(show: Show) {
        this.openShow(show.id, [...this.state.shows, show]);
        processIPC.send(CHANNELS.save, show);
    }

    private createShow() {
        const names = new Set(this.state.shows.map(({name}) => name));
        let count = 1;
        while (names.has(tr('Show {number}', {number: count}))) {
            ++count;
        }
        this.addShow({
            id: newID(),
            name: tr('Show {number}', {number: count}),
            tracks: [{blocks: [], id: newID(), power: 1}],
            version: 1,
        });
    }

    private deleteShow(show: Show) {
        const shows = this.state.shows.filter((other) => other !== show);
        // Otherwise it would be stored again
        this.unsaved = undefined;
        histories.delete(show.id);
        this.openShow(shows[0]?.id, shows);
        this.setState({dialog: undefined});
        processIPC.send(CHANNELS.delete, show.id);
    }

    // --- Editing ---

    /** Changes the current show. The key tells which changes belong together when undoing, see ShowHistory. */
    private commit(show: Show, key?: string, maxPause?: number) {
        this.history.add(this.show, key, maxPause);
        this.replaceShow(show);
    }

    private replaceShow(show: Show) {
        this.setState(({shows}) => ({shows: shows.map((other) => other.id === show.id ? show : other)}));
        this.preview?.setShow(show);
        this.unsaved = show;
        clearTimeout(this.saveTimer);
        this.saveTimer = setTimeout(() => this.save(), SAVE_DELAY_MS);
        if (this.coilPlays && !this.coilTimer) {
            this.coilTimer = setTimeout(() => this.sendToCoil(), COIL_UPDATE_MS);
        }
    }

    private sendToCoil() {
        this.coilTimer = undefined;
        if (this.show) {
            processIPC.send(CHANNELS.changed, this.show);
        }
    }

    private save() {
        clearTimeout(this.saveTimer);
        if (this.unsaved) {
            processIPC.send(CHANNELS.save, this.unsaved);
            this.unsaved = undefined;
        }
    }

    private changeBlocks(blocks: ShowBlock[], key?: string, maxPause?: number) {
        this.changeTrack({blocks}, key, maxPause);
    }

    private changeTrack(changes: Partial<ShowTrack>, key?: string, maxPause?: number, index = this.trackIndex) {
        const show = this.show;
        const tracks = show.tracks.map((track, i) => i === index ? {...track, ...changes} : track);
        this.commit({...show, tracks}, key, maxPause);
    }

    private transfer(from: number, to: number, ids: string[], shift: number, key: string) {
        const show = this.show;
        const group = show.tracks[from].blocks.filter(({id}) => ids.includes(id));
        const start = Math.max(0, group[0].start + shift);
        this.commit({...show, tracks: show.tracks.map((track, i) => {
            if (i === from) {
                return {...track, blocks: track.blocks.filter(({id}) => !ids.includes(id))};
            }
            return i === to ? {...track, blocks: insertBlocks(track.blocks, group, start)} : track;
        })}, key, Infinity);
        this.setState({activeTrack: to, selectedIDs: ids});
    }

    private setOutput(index: number, output: string) {
        // A running show keeps the coils it was started with
        this.stop();
        const show = this.show;
        this.commit({...show, tracks: show.tracks.map((track, i) => {
            if (i !== index) {
                return track;
            } else if (output === 'off') {
                return {...track, muted: true};
            }
            const coil = Number(output);
            return {
                ...track, coil: coil > 1 ? coil : undefined, muted: false,
                speakers: output === 'speakers' || undefined,
            };
        })});
    }

    private activate(activeTrack: number) {
        if (activeTrack !== this.trackIndex) {
            this.setState({activeTrack, selectedIDs: []});
        }
    }

    private addTrack() {
        const show = this.show;
        // The preview has no output for it yet
        this.stop();
        this.commit({...show, tracks: [...show.tracks, {blocks: [], id: newID(), power: 1}]});
        this.setState({activeTrack: show.tracks.length, selectedIDs: []});
    }

    // Can be undone
    private removeTrack(index: number) {
        const show = this.show;
        this.stop();
        this.commit({...show, tracks: show.tracks.filter((_, i) => i !== index)});
        this.setState({activeTrack: Math.max(0, this.trackIndex - (index <= this.trackIndex ? 1 : 0)), selectedIDs: []});
    }

    private undo() {
        if (this.history.canUndo) {
            this.replaceShow(this.history.undo(this.show));
        }
    }

    private redo() {
        if (this.history.canRedo) {
            this.replaceShow(this.history.redo(this.show));
        }
    }

    // New blocks go to the playhead, which then moves behind them: adding several puts them one after the other
    private add(block: ShowBlock) {
        const blocks = insertBlock(this.blocks, block, this.position);
        this.changeBlocks(blocks);
        this.setState({dialog: undefined, selectedIDs: [block.id], unreadable: undefined});
        if (this.state.playback === 'stopped') {
            this.setState({cursor: blockEnd(blocks.find(({id}) => id === block.id))});
        }
    }

    // What is set with the sliders right now is a good start, unless the coil would do nothing
    private getDefaults() {
        const {sliders} = this.state;
        return {
            id: newID(),
            ontime: sliders?.ontimeAbs || Math.round(this.maxOntime / 4),
            start: 0,
            volume: sliders?.volumeFraction || 1,
        };
    }

    private addNormalBlock() {
        const {sliders} = this.state;
        const bursts = sliders?.burstOntime > 0 && sliders.burstOfftime > 0;
        this.add({
            ...this.getDefaults(),
            bps: sliders?.bps ?? 100,
            burstOff: bursts ? sliders.burstOfftime : 0,
            burstOn: bursts ? sliders.burstOntime : 0,
            duration: DEFAULT_BLOCK_SECONDS,
            type: 'normal',
        });
    }

    private recordingToPlace?: string;

    private addRecording(filename: string) {
        this.recordingToPlace = filename;
        this.requestSong(filename);
    }

    // Into the marked track, at the time where it was started. Nothing already there is moved or replaced: if there
    // is something in the way, it gets a track of its own.
    private placeRecording(filename: string) {
        this.recordingToPlace = undefined;
        const song = this.songs.get(filename);
        const show = this.show;
        const {time, track} = this.recordAt ?? {time: 0, track: this.trackIndex};
        const duration = Math.max(1, roundTime(song.duration));
        const block: ShowBlock = {
            ...this.getDefaults(), duration, fileDuration: duration, filename, offset: 0, start: time, type: 'midi',
        };
        const free = (blocks: ShowBlock[]) =>
            blocks.every((other) => blockEnd(other) <= time || other.start >= roundTime(time + duration));
        let target = show.tracks[track] && free(show.tracks[track].blocks) ? track :
            show.tracks.findIndex((other, i) => i > track && free(other.blocks));
        const tracks = [...show.tracks];
        if (target < 0) {
            if (tracks.length >= MAX_TRACKS) {
                this.setState({recordMessage: tr('No free track. The recording is in the MIDI archive.')});
                return;
            }
            target = tracks.push({blocks: [], id: newID(), power: 1}) - 1;
        }
        tracks[target] = {
            ...tracks[target], blocks: [...tracks[target].blocks, block].sort((a, b) => a.start - b.start),
        };
        this.commit({...show, tracks});
        this.setState({activeTrack: target, selectedIDs: [block.id]});
        if (target !== track) {
            this.setState({recordMessage: tr('Something was in the way, so it went to track {number}.', {
                number: target + 1,
            })});
        }
    }

    // The length known to the archive is wrong for files that change their tempo, so the file itself is needed
    private addMidiBlock(filename: string) {
        const song = this.songs.get(filename);
        if (song) {
            this.insertWhenLoaded = undefined;
            const duration = Math.max(1, roundTime(song.duration));
            this.add({...this.getDefaults(), duration, fileDuration: duration, filename, offset: 0, type: 'midi'});
        } else if (this.insertWhenLoaded !== filename) {
            this.insertWhenLoaded = filename;
            this.setState({dialog: undefined});
            this.requestSong(filename);
        } else {
            this.insertWhenLoaded = undefined;
            this.setState({unreadable: filename});
        }
    }

    private get selectedTempo(): ShowTempo | undefined {
        const block = this.selected;
        const song = block?.type === 'midi' && this.songs.get(block.filename);
        return song ? {beatsPerBar: song.beatsPerBar, bpm: new TempoMap(song.tempos).bpm} : undefined;
    }

    private editNotes() {
        // Both would be heard at once
        if (!this.coilPlays) {
            this.preview?.pause();
        }
        this.setState({dialog: {blockID: this.selected.id, type: 'notes'}});
    }

    /** The result is a new file, as others could be using the old one. */
    private saveNotes(block: MidiBlock, bytes: Uint8Array) {
        const base = songName(block.filename).replace(/ \((edited|bearbeitet)\)(_\d+)?$/, '');
        this.edited = {blockID: block.id, bytes, showID: this.show.id};
        this.setState({dialog: {blockID: block.id, saving: true, type: 'notes'}});
        processIPC.send(IPC_CONSTANTS_TO_MAIN.midiPlaylist.saveEdited, {
            bytes: [...bytes], name: tr('{name} (edited)', {name: base}),
        });
    }

    private onEditedSaved(filename: string | undefined, error: string | undefined) {
        const {blockID, bytes, showID} = this.edited;
        this.edited = undefined;
        const block = this.blocks.find(({id}) => id === blockID);
        if (showID !== this.show?.id || block?.type !== 'midi') {
            return;
        }
        if (!filename) {
            this.setState({dialog: {blockID, error, type: 'notes'}});
            return;
        }
        const song = parseMidiSong(bytes);
        this.songs.set(filename, song);
        this.requestedSongs.add(filename);
        const fileDuration = Math.max(block.fileDuration, roundTime(song.duration));
        // The new file has its notes in other tracks than the old one
        const changes: Partial<MidiBlock> = {fileDuration, filename, mutedParts: undefined};
        // Notes added at the end are to be heard, unless the block ended earlier on purpose
        if (block.offset + block.duration >= block.fileDuration - 0.002) {
            changes.duration = roundTime(fileDuration - block.offset);
        }
        this.changeBlocks(changeBlock(this.blocks, blockID, changes));
        forgetDraft();
        this.setState({dialog: undefined});
    }

    private split() {
        const block = this.selected;
        if (canSplit(block, this.position)) {
            const secondID = newID();
            this.changeBlocks(splitBlock(this.blocks, block.id, this.position, secondID));
            this.setState({selectedIDs: [secondID]});
        }
    }

    private duplicate() {
        const copies = this.selection.map((block) => ({...block, id: newID()}));
        if (copies.length > 0) {
            this.changeBlocks(duplicateBlocks(this.blocks, copies));
            this.setState({selectedIDs: copies.map(({id}) => id)});
        }
    }

    private copy() {
        clipboard = this.selection;
        // Pasting is possible now
        this.forceUpdate();
    }

    // As with new blocks the playhead moves behind them, so pasting repeatedly puts them one after the other
    private paste(time: number) {
        if (clipboard.length === 0) {
            return;
        }
        const added = clipboard.map((block) => ({...block, id: newID()}));
        const blocks = pasteBlocks(this.blocks, added, time);
        this.changeBlocks(blocks);
        this.setState({selectedIDs: added.map(({id}) => id)});
        if (this.state.playback === 'stopped') {
            this.setState({cursor: blockEnd(blocks.find(({id}) => id === added[added.length - 1].id))});
        }
    }

    private remove() {
        const selection = this.selection;
        if (selection.length > 0) {
            this.changeBlocks(this.blocks.filter((block) => !selection.includes(block)));
            this.setState({selectedIDs: []});
        }
    }

    private toggleRipple() {
        ripple.set(!ripple.value);
        this.forceUpdate();
    }

    private zoom(factor: number) {
        this.setState(({scale}) => ({scale: Math.max(MIN_SCALE, Math.min(MAX_SCALE, scale * factor))}));
    }

    private fit() {
        const length = showLength(this.show);
        const scale = this.timelineRef.current.prepareFit(length);
        this.setState({scale: length > 0 ? Math.max(MIN_SCALE, Math.min(100, scale)) : 40});
    }

    // --- Playing ---

    private isMissing(filename: string) {
        return this.state.library !== undefined && !this.state.library.some((entry) => entry.filename === filename);
    }

    private requestSongs() {
        for (const block of this.show?.tracks.flatMap((track) => track.blocks) ?? []) {
            if (
                block.type === 'midi' && this.state.library &&
                !this.requestedSongs.has(block.filename) && !this.isMissing(block.filename)
            ) {
                this.requestSong(block.filename);
            }
        }
    }

    private requestSong(filename: string) {
        this.requestedSongs.add(filename);
        processIPC.send(IPC_CONSTANTS_TO_MAIN.midiPlaylist.requestPreviewFile, filename);
    }

    private togglePlay() {
        if (showLength(this.show) === 0) {
            return;
        }
        const {cursor, playback} = this.state;
        const position = cursor >= showLength(this.show) ? 0 : cursor;
        if (this.coilPlays) {
            processIPC.send(playback === 'playing' ? CHANNELS.pause : CHANNELS.resume, undefined);
        } else if (playback === 'playing') {
            this.preview.pause();
        } else {
            this.playFrom(playback === 'paused' && !this.state.outputToCoil ? undefined : position);
        }
    }

    // On the coil or on this PC, depending on the switch
    private playFrom(position?: number) {
        if (this.state.outputToCoil) {
            processIPC.send(CHANNELS.start, {coils: this.props.coils, position, show: this.show});
            return;
        }
        if (!this.preview) {
            const outputs = this.show.tracks.map((_, i) => this.previewOutputs[i] ??
                (this.previewOutputs[i] = new ShowPreviewOutput(() => this.maxOntime)));
            this.preview = new ShowPlayer(this.show, outputs, (filename) => this.songs.get(filename));
            this.preview.onChange = () => this.onPreviewState();
        }
        this.preview.play(position);
    }

    private stop() {
        if (this.coilPlays) {
            processIPC.send(CHANNELS.stop, undefined);
        }
        this.endPreview();
        // The coil tells by itself when it has stopped
        this.setState({cursor: 0, playback: this.coilPlays ? this.state.playback : 'stopped'});
    }

    private endPreview() {
        const preview = this.preview;
        this.preview = undefined;
        preview?.stop();
    }

    private seek(time: number) {
        if (this.coilPlays) {
            processIPC.send(CHANNELS.seek, time);
            this.coilState = {...this.coilState, position: time};
            this.coilStateTime = performance.now();
        } else {
            this.preview?.seek(time);
        }
        this.setState({cursor: time});
    }

    private onPreviewState() {
        const {preview} = this;
        if (!preview) {
            return;
        }
        if (preview.state === 'stopped') {
            this.preview = undefined;
        }
        // While recording the cursor marks where it started
        this.setState({cursor: this.recorder ? this.state.cursor : preview.position, playback: preview.state});
    }

    private onCoilState(state: ShowPlayerState) {
        const played = this.coilPlays;
        this.coilState = state;
        this.coilStateTime = performance.now();
        if (this.coilPlays) {
            this.endPreview();
            if (!played || this.state.playback !== state.state) {
                // It may have been started before this panel was opened
                this.setState({outputToCoil: true, playback: state.state});
            }
        } else if (played) {
            this.setState({cursor: this.recorder ? this.state.cursor : 0, playback: 'stopped'});
        }
    }

    // --- Recording ---

    private startRecordingByKey() {
        this.setState({recordBarOpen: true}, () => this.startRecording());
    }

    private startRecording() {
        const cursor = roundTime(this.position);
        const {bpm, metronome} = this.state.recordSettings;
        this.stop();
        this.setState({countIn: 1, cursor, recordMessage: undefined, recording: true});
        this.recordAt = {time: cursor, track: this.trackIndex};
        let playing = false;
        this.recorder = new PianoMidiRecorder(bpm, 4, {
            onBeat: (countIn, accent) => {
                if (countIn !== this.state.countIn) {
                    this.setState({countIn});
                }
                if (countIn !== undefined || metronome) {
                    this.clicks.click(accent);
                }
                // The other tracks start together with the recording
                if (countIn === undefined && !playing) {
                    playing = true;
                    if (cursor < showLength(this.show)) {
                        this.playFrom(cursor);
                    }
                }
            },
        });
        this.props.setCapture((note, on) => this.recorder?.recordNote(note, on));
    }

    /** The recording is stored in the archive, like all MIDI files, and then inserted where it was started. */
    private stopRecording() {
        if (!this.recorder) {
            return;
        }
        const recording = this.recorder.finish(tr('{name} recording', {name: this.show.name}));
        this.recorder = undefined;
        this.props.setCapture(undefined);
        if (this.coilPlays) {
            processIPC.send(CHANNELS.stop, undefined);
        }
        this.endPreview();
        this.setState({playback: 'stopped'});
        this.setState({countIn: undefined, recording: false});
        if (recording) {
            this.waitingForRecording = true;
            processIPC.send(IPC_CONSTANTS_TO_MAIN.midiPlaylist.saveRecording, recording);
        } else {
            this.setState({recordMessage: tr('Nothing was played, nothing was inserted.')});
        }
    }

    // While playing this runs with every frame of the screen, without rendering the panel
    private showPosition = () => {
        cancelAnimationFrame(this.animation);
        const playing = this.state.playback === 'playing' || this.recorder !== undefined;
        const position = this.position;
        this.timelineRef.current?.setPosition(position, playing);
        playAudio(this.show, position, this.state.playback === 'playing', (filename) => this.songs.get(filename));
        if (this.timeRef.current) {
            this.timeRef.current.textContent = formatTime(position, 1);
        }
        if (playing) {
            this.animation = requestAnimationFrame(this.showPosition);
        }
    }

    private readonly onKeyDown = (ev: KeyboardEvent) => {
        const target = document.activeElement as HTMLElement | null;
        const typing = target instanceof HTMLInputElement ?
            target.type !== 'range' :
            ['TEXTAREA', 'SELECT'].includes(target?.tagName) || target?.isContentEditable;
        // Ending a recording works wherever the focus is. All other keys play notes.
        if (this.recorder) {
            if (ev.key === ' ' || ev.key === 'Escape') {
                ev.preventDefault();
                this.stopRecording();
            }
            return;
        }
        if (typing || this.state.dialog || ev.defaultPrevented || !this.show) {
            return;
        }
        const control = ev.ctrlKey || ev.metaKey;
        const key = ev.key.toLowerCase();
        const action = (() => {
            if (control) {
                return {
                    a: () => this.setState({selectedIDs: this.blocks.map(({id}) => id)}),
                    // Marked text is copied as usual
                    c: this.selection.length > 0 && !getSelection().toString() && (() => this.copy()),
                    d: () => this.duplicate(),
                    v: () => this.paste(this.position),
                    x: this.selection.length > 0 && !getSelection().toString() && (() => {
                        this.copy();
                        this.remove();
                    }),
                    y: () => this.redo(),
                    z: () => ev.shiftKey ? this.redo() : this.undo(),
                }[key];
            } else {
                return {
                    ' ': () => this.togglePlay(),
                    'backspace': () => this.selectedClip ? this.removeClip() : this.remove(),
                    'delete': () => this.selectedClip ? this.removeClip() : this.remove(),
                    'escape': () => this.setState({selectedIDs: []}),
                    'home': () => this.seek(0),
                    'r': () => !ev.repeat && this.startRecordingByKey(),
                    'v': () => this.toggleRipple(),
                    's': () => this.split(),
                    // tslint:disable-next-line:object-literal-sort-keys
                    'e': () => this.selectedTempo && this.editNotes(),
                }[key];
            }
        })();
        if (action) {
            ev.preventDefault();
            action();
        }
    }
}
