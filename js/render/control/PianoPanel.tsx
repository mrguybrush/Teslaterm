import React from "react";
import {Form} from "react-bootstrap";
import {PlayFill, StopFill, Trash} from "react-bootstrap-icons";
import {CoilID} from "../../common/constants";
import {TextKey, tr} from "../../common/i18n";
import {IPC_CONSTANTS_TO_MAIN} from "../../common/IPCConstantsToMain";
import {IPC_CONSTANTS_TO_RENDERER} from "../../common/IPCConstantsToRenderer";
import {MidiRecording} from "../../common/MidiPlaylistTypes";
import {AutonomousPreset} from "../../common/UIConfig";
import {CoilSynth} from "../audio/CoilSynth";
import {processIPC} from "../ipc/IPCProvider";
import {TTComponent} from "../TTComponent";
import {RecordButton} from "../ui/RecordButton";
import {MidiInputRouting} from "./MidiInputRouting";
import {MidiSourceSelect} from "./MidiSourceSelect";
import {PianoMidiRecorder} from "./PianoMidiRecorder";
import {pianoSettings} from "./PianoSettings";
import {SoundDialog} from "./SoundDialog";
import {clearPianoMidiHandler, PianoMidiHandler, setPianoMidiHandler} from "./PianoMidiInput";

export type NoteCapture = (note: number, on: boolean) => void;

export interface PianoPanelProps {
    coil: CoilID;
    // Whether this is one of multiple connected coils.
    multicoil: boolean;
    // Whether a MIDI input is used without having been picked by hand
    midiEnabled: boolean;
    disabled: boolean;
    // Whether the keyboard listeners should be active at all - once turned on here, it keeps
    // working even after switching to a different bottom tab.
    active: boolean;
    setActive: (active: boolean) => void;
    // Whether to actually render the on-screen keyboard/controls (only when this tab is selected).
    visible: boolean;
    // Set while something else records what is played here. Until then nothing of it goes to the coil.
    capture?: NoteCapture;
    // User-saved Autonomous mode presets, persisted outside this component - the 10 built-in ones
    // live only here since they never change.
    autonomousPresets: AutonomousPreset[];
}

// Input types that don't consume regular letter/digit keystrokes, so focus sitting on one of
// these (e.g. right after clicking a checkbox) must not block piano keys.
const NON_TEXT_INPUT_TYPES = new Set([
    'checkbox', 'radio', 'button', 'submit', 'reset', 'range', 'color', 'file', 'image',
]);

function isTypingTarget(target: EventTarget | null): boolean {
    if (!(target instanceof HTMLElement)) {
        return false;
    }
    if (target instanceof HTMLInputElement) {
        return !NON_TEXT_INPUT_TYPES.has(target.type);
    }
    return target.tagName === 'TEXTAREA' || target.tagName === 'SELECT' || target.isContentEditable;
}

type KeyboardLayout = 'en' | 'de';

interface WhiteKeyDef {
    note: number;
    key: string;
}

interface BlackKeyDef {
    afterWhiteIndex: number;
    note: number;
    key: string;
}

const WHITE_KEYS: WhiteKeyDef[] = [
    {key: 'Z', note: 60},
    {key: 'X', note: 62},
    {key: 'C', note: 64},
    {key: 'V', note: 65},
    {key: 'B', note: 67},
    {key: 'N', note: 69},
    {key: 'M', note: 71},
    {key: 'Q', note: 72},
    {key: 'W', note: 74},
    {key: 'E', note: 76},
    {key: 'R', note: 77},
    {key: 'T', note: 79},
    {key: 'Y', note: 81},
    {key: 'U', note: 83},
    {key: 'I', note: 84},
];

const BLACK_KEYS: BlackKeyDef[] = [
    {afterWhiteIndex: 0, key: 'S', note: 61},
    {afterWhiteIndex: 1, key: 'D', note: 63},
    {afterWhiteIndex: 3, key: 'G', note: 66},
    {afterWhiteIndex: 4, key: 'H', note: 68},
    {afterWhiteIndex: 5, key: 'J', note: 70},
    {afterWhiteIndex: 7, key: '2', note: 73},
    {afterWhiteIndex: 8, key: '3', note: 75},
    {afterWhiteIndex: 10, key: '5', note: 78},
    {afterWhiteIndex: 11, key: '6', note: 80},
    {afterWhiteIndex: 12, key: '7', note: 82},
];

// German (QWERTZ) keyboards swap the Z and Y keys relative to English (QWERTY) - every other
// letter/digit used here sits at the same position on both layouts.
function displayKey(baseKey: string, layout: KeyboardLayout): string {
    if (layout === 'de') {
        if (baseKey === 'Z') {
            return 'Y';
        }
        if (baseKey === 'Y') {
            return 'Z';
        }
    }
    return baseKey;
}

const TRANSPOSE_MIN = -24;
const TRANSPOSE_MAX = 24;
const OCTAVE_SEMITONES = 12;
const BPM_MIN = 20;
const BPM_MAX = 300;
const BPM_DEFAULT = 120;
const TAP_RESET_GAP_MS = 2000;
const TAP_HISTORY_LENGTH = 8;
const ARPEGGIO_INTERVALS_MAJOR = [0, 4, 7]; // major triad: root, major third, perfect fifth
const ARPEGGIO_INTERVALS_MINOR = [0, 3, 7]; // minor triad: root, minor third, perfect fifth
// The 3 notes of an arpeggio triad fit into a single BPM beat by default (played as a triplet),
// not one note per beat - the latter felt sluggish at any reasonable tempo. Adjustable in the UI.
const ARPEGGIO_NOTES_PER_BEAT_DEFAULT = 3;
// Below 1 means slower than one note per beat (e.g. 0.5 = one note every 2 beats); the top end
// goes well past what's musically a "triplet feel" for genuinely fast, buzzy arpeggios.
const ARPEGGIO_NOTES_PER_BEAT_MIN = 0.1;
const ARPEGGIO_NOTES_PER_BEAT_MAX = 64;
const ARPEGGIO_NOTES_PER_BEAT_STEP = 0.1;
const SLIDE_FACTOR_DEFAULT = 1;
const SLIDE_FACTOR_MIN = 0.1;
const SLIDE_FACTOR_MAX = 8;
const SLIDE_STEP_MS = 20;
// Widen the MIDI pitch bend range (default firmware range is +-2 semitones) so a slide can
// smoothly cover the full width of this 2-octave keyboard.
const BEND_RANGE_SEMITONES = 24;
const MIDI_CHANNEL = 0;
// Common time signatures for the metronome - only the beat count (numerator) matters here, since
// that's all that decides which beat in the bar gets the accent.
const TIME_SIGNATURES: Array<{ label: string, beats: number }> = [
    {beats: 4, label: '4/4'},
    {beats: 3, label: '3/4'},
    {beats: 2, label: '2/4'},
    {beats: 6, label: '6/8'},
];
const BEATS_PER_BAR_DEFAULT = 4;
const NOTE_NAMES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];

// Autonomous mode: a small generative melody algorithm, deliberately kept to just 5 parameters
// (root, scale, density, range, randomness) so it stays quick to dial in rather than becoming its
// own sub-app. Everything else about the algorithm (rest chance, note hold length, step size) is a
// fixed internal choice, not exposed as a knob.
const SCALES: Record<string, { label: TextKey, intervals: number[] }> = {
    major: {intervals: [0, 2, 4, 5, 7, 9, 11], label: 'Major'},
    minor: {intervals: [0, 2, 3, 5, 7, 8, 10], label: 'Minor'},
    pentatonicMajor: {intervals: [0, 2, 4, 7, 9], label: 'Pentatonic major'},
    pentatonicMinor: {intervals: [0, 3, 5, 7, 10], label: 'Pentatonic minor'},
    chromatic: {intervals: [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11], label: 'Chromatic'},
};
type AutonomousScale = keyof typeof SCALES;
const AUTONOMOUS_DENSITY_DEFAULT = 2;
const AUTONOMOUS_DENSITY_MIN = 0.25;
const AUTONOMOUS_DENSITY_MAX = 8;
const AUTONOMOUS_DENSITY_STEP = 0.25;
const AUTONOMOUS_RANGE_OCTAVES_MIN = 1;
const AUTONOMOUS_RANGE_OCTAVES_MAX = 3;
const AUTONOMOUS_RANGE_OCTAVES_DEFAULT = 2;
const AUTONOMOUS_RANDOMNESS_DEFAULT = 0.4;
const AUTONOMOUS_RANDOMNESS_STEP = 0.05;
const AUTONOMOUS_ROOT_DEFAULT = 0; // C
// How long a generated note stays held, as a fraction of the step interval - leaves a small gap
// before the next note instead of a fully legato, blurred-together stream.
const AUTONOMOUS_NOTE_HOLD_FRACTION = 0.85;
// Small fixed chance of a rest instead of a note each step, so the line breathes a little instead
// of being a nonstop stream of notes.
const AUTONOMOUS_REST_PROBABILITY = 0.12;
const AUTONOMOUS_DROID_MODE_DEFAULT = false;

// 10 starting points covering a spread of moods - all just combinations of the same 5 parameters
// (plus droid mode and the shared BPM), nothing these presets do couldn't be dialed in by hand.
const BUILT_IN_AUTONOMOUS_PRESETS: Array<AutonomousPreset & { name: TextKey }> = [
    {bpm: 70, density: 1, droidMode: false, name: 'Epic', randomness: 0.25, rangeOctaves: 3, root: 2, scale: 'minor'},
    {bpm: 160, density: 5, droidMode: true, name: 'Droid', randomness: 0.8, rangeOctaves: 1, root: 0, scale: 'chromatic'},
    {bpm: 60, density: 0.5, droidMode: false, name: 'Calm', randomness: 0.15, rangeOctaves: 2, root: 0, scale: 'pentatonicMajor'},
    {bpm: 240, density: 8, droidMode: false, name: 'Chaotic', randomness: 1, rangeOctaves: 3, root: 0, scale: 'chromatic'},
    {bpm: 90, density: 1, droidMode: false, name: 'Mysterious', randomness: 0.5, rangeOctaves: 2, root: 6, scale: 'minor'},
    {bpm: 130, density: 3, droidMode: false, name: 'Playful', randomness: 0.35, rangeOctaves: 2, root: 0, scale: 'pentatonicMajor'},
    {bpm: 65, density: 0.75, droidMode: false, name: 'Melancholic', randomness: 0.1, rangeOctaves: 1, root: 9, scale: 'minor'},
    {bpm: 80, density: 1.5, droidMode: true, name: 'Space', randomness: 0.6, rangeOctaves: 2, root: 0, scale: 'chromatic'},
    {bpm: 110, density: 2, droidMode: false, name: 'Heroic', randomness: 0.2, rangeOctaves: 3, root: 0, scale: 'major'},
    {bpm: 190, density: 8, droidMode: true, name: 'Glitch', randomness: 0.9, rangeOctaves: 1, root: 0, scale: 'chromatic'},
];

function clampNote(note: number): number {
    return Math.max(0, Math.min(127, note));
}

// MIDI 60 = C4 (matches NOTE_LETTER_TO_MIDI's c: 60 below) - shown on each on-screen key so it's
// clear which actual pitch a key/letter triggers, not just which letter triggers it.
function noteName(midiNote: number): string {
    const name = NOTE_NAMES[((midiNote % 12) + 12) % 12];
    const octave = Math.floor(midiNote / 12) - 1;
    return `${name}${octave}`;
}

function noteOnBytes(note: number, velocity: number = 127): Uint8Array {
    return new Uint8Array([0x90 | MIDI_CHANNEL, note, velocity]);
}

function noteOffBytes(note: number): Uint8Array {
    return new Uint8Array([0x80 | MIDI_CHANNEL, note, 0]);
}

function pitchBendBytes(semitoneOffset: number): Uint8Array {
    const clamped = Math.max(-BEND_RANGE_SEMITONES, Math.min(BEND_RANGE_SEMITONES, semitoneOffset));
    const raw = Math.max(0, Math.min(16383, Math.round((clamped / BEND_RANGE_SEMITONES) * 8192) + 8192));
    return new Uint8Array([0xE0 | MIDI_CHANNEL, raw & 0x7F, (raw >> 7) & 0x7F]);
}

function controlChangeBytes(controller: number, value: number): Uint8Array {
    return new Uint8Array([0xB0 | MIDI_CHANNEL, controller, value]);
}

// Pages of settings next to the keyboard
type PianoModule = 'play' | 'record' | 'loop' | 'auto';

interface PianoPanelState {
    module: PianoModule;
    soundOpen?: boolean;
    // The next key played becomes the split point
    learningSplit?: boolean;
    pressedBaseNotes: Set<number>;
    layout: KeyboardLayout;
    transpose: number;
    slideEnabled: boolean;
    arpeggioEnabled: boolean;
    // Single tempo driving both slide duration and arpeggio note speed (one beat each).
    bpm: number;
    // While off, everything is only heard on this PC
    outputToCoil: boolean;
    // Alternative keyboard mapping for arpeggios: the A-G letter keys directly play the
    // same-named chord (key "C" -> C major/minor arpeggio) instead of following the normal piano
    // key layout - a "chord organ" style mapping for quickly jamming named chords.
    absoluteChordKeys: boolean;
    // Multiplier on the beat length used for slide duration (1 = exactly one beat).
    slideFactor: number;
    // How many arpeggio notes fit into a single beat.
    arpeggioNotesPerBeat: number;
    metronomeEnabled: boolean;
    // Flips every beat while the metronome runs, driving the visual pulse.
    metronomeFlash: boolean;
    // Audible click alongside the visual pulse - purely local (Web Audio), never sent to the coil.
    metronomeSoundEnabled: boolean;
    // Numerator of the selected time signature - decides which beat in the bar gets the accent.
    beatsPerBar: number;
    loopStationEnabled: boolean;
    loopRecording: boolean;
    // Set once the first layer is closed; undefined means no loop length has been established yet.
    loopLengthMs?: number;
    loopLayersView: LoopLayerView[];
    // A custom "arpeggio": instead of cycling through chord tones, a held key repeats a recorded
    // rhythm of retriggers, cycling every beatPatternBeats beats. beatPattern holds each pulse as a
    // 0..1 fraction of that whole cycle (not of a single beat - a tapped-in rhythm rarely fits in
    // exactly one beat, and squeezing it into one would bunch fast taps into an inaudible blur).
    beatRecordEnabled: boolean;
    recordingBeat: boolean;
    beatPattern: BeatPatternEvent[];
    beatPatternBeats: number;
    // Generative "play itself" mode - no key presses needed, a small random-walk algorithm picks
    // the notes once Play is pressed, constrained by the 5 parameters below.
    autonomousEnabled: boolean;
    autonomousPlaying: boolean;
    autonomousRoot: number;
    autonomousScale: AutonomousScale;
    autonomousDensity: number;
    autonomousRangeOctaves: number;
    autonomousRandomness: number;
    // Glides continuously between generated notes instead of retriggering discretely, for a
    // sliding, warbling "R2D2" character - not one of the 5 core parameters, an extra toggle.
    autonomousDroidMode: boolean;
    // Name of the currently loaded preset ('' means unsaved/custom), and the name typed into the
    // "save as" field - kept separate so loading a preset doesn't clobber whatever the user is
    // mid-typing for a new one.
    autonomousPresetName: string;
    newAutonomousPresetName: string;
    // MIDI Record: writes what is played to a file in the MIDI library.
    midiRecording: boolean;
    // 1 to 4 while counting in, undefined once the actual recording is running
    midiRecordCountIn?: number;
    midiRecordName: string;
    midiRecordMetronome: boolean;
    midiRecordStatus: string;
    // The most recent recording, kept so it can be played back right away
    lastMidiRecording?: MidiRecording;
    playingMidiRecording: boolean;
}

// Natural note letters mapped to their pitch class in the same octave the normal keyboard layout
// starts from (Z = C4 = 60) - only used when absoluteChordKeys is on.
const NOTE_LETTER_TO_MIDI: Record<string, number> = {
    a: 69, b: 71, c: 60, d: 62, e: 64, f: 65, g: 67,
};

interface ArpeggioRun {
    handle?: ReturnType<typeof setInterval>;
    notes: number[];
    index: number;
    soundingNote?: number;
}

// Which mechanism actually made a given held key sound - recorded at press time and used at
// release time instead of re-checking the live checkboxes, so toggling a mode mid-hold (e.g.
// turning Slide time off while a slid note is still down) can't leave that note stuck on: release
// always tears down whatever actually started it, not whatever the checkboxes currently say.
type SoundMode = 'normal' | 'slide' | 'arpeggio' | 'beat' | 'chord';

interface BeatRun {
    note: number;
    pendingTimeouts: Array<ReturnType<typeof setTimeout>>;
}

// A single recorded press or release, timestamped as a 0..1 fraction of the whole pattern cycle -
// captures actual note durations (not just onsets), so a held tap sounds as long as it was held.
interface BeatPatternEvent {
    offset: number;
    on: boolean;
}

const DEFAULT_BEAT_PATTERN: BeatPatternEvent[] = [{offset: 0, on: true}, {offset: 0.5, on: false}];

// A single recorded note on/off, timestamped relative to the start of the loop cycle.
interface LoopEvent {
    offsetMs: number;
    note: number;
    on: boolean;
    velocity?: number;
}

interface LoopLayer {
    id: number;
    events: LoopEvent[];
    muted: boolean;
}

interface LoopLayerView {
    id: number;
    muted: boolean;
    noteCount: number;
}

export class PianoPanel extends TTComponent<PianoPanelProps, PianoPanelState> {
    // How hard the held keys of a MIDI keyboard were struck, by base note
    private readonly velocities = new Map<number, number>();
    private stopListeningVelocity?: () => void;
    // Slide time makes the keyboard behave as a single monophonic glide voice (MIDI pitch bend
    // is channel-wide, so a "slide" can only meaningfully apply to one sounding note at a time).
    // These two track which physical key currently owns that one voice.
    private monoOwnerBaseNote?: number;
    private monoSoundingNote?: number;
    private slideAnimationHandle?: ReturnType<typeof setInterval>;
    // Base notes currently held down, oldest first - used so that releasing the top (currently
    // sounding) note while slide time is on can glide back down to whichever key is still held.
    private readonly heldStack: number[] = [];
    // Used only while slide time is off, where every key independently owns its own note-on/off.
    private readonly soundingNoteFor = new Map<number, number>();
    private readonly arpeggioRuns = new Map<number, ArpeggioRun>();
    private readonly beatRuns = new Map<number, BeatRun>();
    // Absolute chord keys with Arpeggio off: all three tones held together instead of cycled.
    private readonly chordNotesFor = new Map<number, number[]>();
    // What actually made each currently-held key sound, recorded at press time - see SoundMode.
    private readonly soundModeFor = new Map<number, SoundMode>();
    private beatRecordStartTime?: number;
    private beatRecordTaps: Array<{ t: number, on: boolean }> = [];
    // First-layer recording only: lazily set on the first note actually played (not on the Record
    // click), and kept updated on every subsequent event so the last one - normally a release -
    // marks where the loop should end.
    private firstLayerLastEventTime?: number;
    private midiRecorder?: PianoMidiRecorder;
    private waitingForSavedRecording = false;
    private midiPlaybackTimeouts: Array<ReturnType<typeof setTimeout>> = [];
    // Every currently sounding voice and where it is sounding. A note has to be ended where it was
    // started, which isn't necessarily the output selected by then.
    private readonly soundingVoices = new Map<string, { note: number, onCoil: boolean }>();
    // Tracked live (not just at press time) so an already-running arpeggio switches between
    // major/minor as soon as AltGr is pressed or released, instead of only at the initial press.
    private altGrHeld = false;
    // Timestamps of recent taps of the "Tap" tempo button.
    private readonly tapTimestamps: number[] = [];
    private readonly synth = new CoilSynth();
    private metronomeHandle?: ReturnType<typeof setInterval>;
    // Which beat of the bar the metronome is currently on - decides which click gets the accent.
    private metronomeBeatIndex = 0;
    private autonomousHandle?: ReturnType<typeof setInterval>;
    private autonomousHoldHandle?: ReturnType<typeof setTimeout>;
    // Droid mode's note-to-note pitch ramp - a separate handle from the manual Slide feature's,
    // even though both ultimately animate the same channel-wide MIDI pitch bend.
    private autonomousGlideHandle?: ReturnType<typeof setInterval>;
    // Current position within the scale-degree range (0..scaleStepCount()-1), driving the random
    // walk between steps.
    private autonomousPositionIndex = 0;
    private autonomousSoundingNote?: number;

    // The loop station's timing/audio state lives in plain instance fields rather than React
    // state - it's driven by setTimeout chains that need to read the current data synchronously
    // and can't wait for a render cycle. `loopLayersView` in React state is a read-only mirror of
    // `loopLayers`, kept in sync explicitly, purely so the layer list can render.
    private loopLengthMs?: number;
    private loopStartTime?: number;
    private loopLayers: LoopLayer[] = [];
    private nextLoopLayerId = 1;
    private loopRecording = false;
    // Mirrors state.loopStationEnabled - the scheduler and record-start guards below run
    // synchronously right after a setState() call in the same event handler, where React's state
    // update hasn't been applied yet, so they need a value that's already up to date at that point.
    private loopStationEnabled = false;
    // Held here, as the selection itself only exists while it is on screen
    private midiInput?: MidiInputRouting;
    private recordStartTime?: number;
    private currentRecordingEvents: LoopEvent[] = [];
    private loopScheduleTimeouts: Array<ReturnType<typeof setTimeout>> = [];
    private recordAutoStopHandle?: ReturnType<typeof setTimeout>;

    constructor(props: PianoPanelProps) {
        super(props);
        this.state = {
            module: 'play',
            absoluteChordKeys: false,
            arpeggioEnabled: false,
            arpeggioNotesPerBeat: ARPEGGIO_NOTES_PER_BEAT_DEFAULT,
            autonomousDensity: AUTONOMOUS_DENSITY_DEFAULT,
            autonomousDroidMode: AUTONOMOUS_DROID_MODE_DEFAULT,
            autonomousEnabled: false,
            autonomousPlaying: false,
            autonomousPresetName: '',
            autonomousRandomness: AUTONOMOUS_RANDOMNESS_DEFAULT,
            autonomousRangeOctaves: AUTONOMOUS_RANGE_OCTAVES_DEFAULT,
            autonomousRoot: AUTONOMOUS_ROOT_DEFAULT,
            autonomousScale: 'major',
            beatPattern: [],
            beatPatternBeats: 1,
            beatRecordEnabled: false,
            beatsPerBar: BEATS_PER_BAR_DEFAULT,
            bpm: pianoSettings.bpm.value,
            layout: pianoSettings.layout.value,
            loopLayersView: [],
            loopRecording: false,
            loopStationEnabled: false,
            metronomeEnabled: false,
            metronomeFlash: false,
            metronomeSoundEnabled: false,
            midiRecordMetronome: true,
            midiRecordName: '',
            midiRecordStatus: '',
            midiRecording: false,
            newAutonomousPresetName: '',
            outputToCoil: false,
            playingMidiRecording: false,
            pressedBaseNotes: new Set(),
            recordingBeat: false,
            slideEnabled: false,
            slideFactor: SLIDE_FACTOR_DEFAULT,
            transpose: pianoSettings.transpose.value,
        };
    }

    private beatMs(): number {
        // Guards against the BPM field transiently holding 0/invalid while being typed into.
        return 60000 / Math.max(1, this.state.bpm);
    }

    public componentDidMount() {
        this.midiInput = MidiInputRouting.acquire(this.props.coil);
        if (!this.props.multicoil) {
            this.midiInput.setOnlyCoil(this.props.midiEnabled);
        }
        if (this.props.active) {
            this.attachListeners();
        }
        setPianoMidiHandler(this.props.coil, this.midiHandler);
        this.synth.prewarm();
        this.stopListeningVelocity = pianoSettings.velocity.listen(() => this.forceUpdate());
        this.addIPCListener(IPC_CONSTANTS_TO_RENDERER.midiPlaylist.recordingSaved, (result) => {
            // With multiple coils there are multiple piano panels, only one of which was recording
            if (this.waitingForSavedRecording) {
                this.waitingForSavedRecording = false;
                this.setState({
                    midiRecordStatus: result.filename
                        ? tr('Saved to the MIDI playlist archive as "{name}"', {name: result.filename})
                        : tr('Saving failed: {error}', {error: result.error}),
                });
            }
        });
    }

    public componentDidUpdate(prevProps: PianoPanelProps, prevState: PianoPanelState) {
        if (prevProps.active !== this.props.active) {
            if (this.props.active) {
                this.attachListeners();
            } else {
                this.detachListeners();
                this.releaseAll();
            }
        }
        if (this.props.capture && this.state.outputToCoil) {
            this.setState({outputToCoil: false});
        }
        if (prevState.outputToCoil !== this.state.outputToCoil) {
            this.onOutputChanged();
        }
        if (prevState.layout !== this.state.layout) {
            pianoSettings.layout.set(this.state.layout);
        }
        if (prevState.transpose !== this.state.transpose) {
            pianoSettings.transpose.set(this.state.transpose);
        }
        // Not what is only there while typing
        if (prevState.bpm !== this.state.bpm && this.state.bpm >= BPM_MIN && this.state.bpm <= BPM_MAX) {
            pianoSettings.bpm.set(this.state.bpm);
        }
        // The metronome's interval is otherwise fixed at whatever BPM was current when it started.
        if (prevState.bpm !== this.state.bpm && this.state.metronomeEnabled) {
            this.startMetronome();
        }
    }

    public componentWillUnmount() {
        super.componentWillUnmount();
        this.stopListeningVelocity?.();
        this.midiInput.release();
        clearPianoMidiHandler(this.props.coil, this.midiHandler);
        this.detachListeners();
        this.releaseAll();
        this.synth.stopAll();
        this.stopMetronome();
        this.stopAutonomous();
        this.stopMidiRecording();
        this.stopMidiPlayback();
        if (this.loopRecording) {
            this.finishRecordingLayer();
        }
        this.stopLoopPlayback();
        if (this.recordAutoStopHandle !== undefined) {
            clearTimeout(this.recordAutoStopHandle);
        }
    }

    private attachListeners() {
        window.addEventListener('keydown', this.onKeyDown);
        window.addEventListener('keyup', this.onKeyUp);
        window.addEventListener('blur', this.onBlur);
    }

    private detachListeners() {
        window.removeEventListener('keydown', this.onKeyDown);
        window.removeEventListener('keyup', this.onKeyUp);
        window.removeEventListener('blur', this.onBlur);
    }

    private releaseAll() {
        for (const baseNote of this.state.pressedBaseNotes) {
            this.release(baseNote);
        }
    }

    // Ends everything that is sounding or would start to sound by itself
    private allNotesOff() {
        this.stopAutonomous();
        this.stopMidiPlayback();
        if (this.state.loopStationEnabled) {
            this.setLoopStationEnabled(false);
        }
        if (this.state.recordingBeat) {
            this.finishBeatRecording();
        }
        this.releaseAll();
        this.finishAnySlide();
        this.monoOwnerBaseNote = undefined;
        this.monoSoundingNote = undefined;
        for (const key of [...this.soundingVoices.keys()]) {
            this.endVoice(key);
        }
        this.synth.stopAll();
        this.midiInput.silenceCoil();
        this.sendMidi(pitchBendBytes(0));
        // "All notes off", for whatever the piano does not know about
        this.sendMidi(controlChangeBytes(0x7B, 0));
    }

    // For everything but notes, which the local synth has no use for
    private sendMidi(bytes: Uint8Array) {
        if (this.state.outputToCoil) {
            processIPC.send(IPC_CONSTANTS_TO_MAIN.midiMessage, bytes);
        }
    }

    // `live` is false only when the loop station's own scheduler is the one triggering the note -
    // otherwise a recording layer would end up capturing the previous layers' looped playback
    // instead of just what the performer is actively playing.
    private playNote(key: string, note: number, live: boolean = true, velocity?: number) {
        if (live) {
            this.recordLoopEvent(note, true, velocity);
            this.midiRecorder?.recordNote(note, true, velocity);
            this.props.capture?.(note, true);
        }
        const previous = this.soundingVoices.get(key);
        if (previous && (previous.note !== note || previous.onCoil !== this.state.outputToCoil)) {
            this.endVoice(key);
        }
        this.soundingVoices.set(key, {note, onCoil: this.state.outputToCoil});
        if (this.state.outputToCoil) {
            processIPC.send(IPC_CONSTANTS_TO_MAIN.midiMessage, noteOnBytes(note, velocity));
        } else {
            this.synth.noteOn(key, note, (velocity ?? 127) / 127);
        }
    }

    private stopNote(key: string, note: number, live: boolean = true) {
        if (live) {
            this.recordLoopEvent(note, false);
            this.midiRecorder?.recordNote(note, false);
            this.props.capture?.(note, false);
        }
        this.endVoice(key);
    }

    private endVoice(key: string) {
        const voice = this.soundingVoices.get(key);
        if (!voice) {
            return;
        }
        this.soundingVoices.delete(key);
        if (voice.onCoil) {
            processIPC.send(IPC_CONSTANTS_TO_MAIN.midiMessage, noteOffBytes(voice.note));
        } else {
            this.synth.noteOff(key);
        }
    }

    // Whatever is still sounding on the previous output ends immediately, rather than only once the
    // key is released.
    private onOutputChanged() {
        for (const [key, voice] of [...this.soundingVoices]) {
            if (voice.onCoil !== this.state.outputToCoil) {
                this.endVoice(key);
            }
        }
        const send = (bytes: Uint8Array) => processIPC.send(IPC_CONSTANTS_TO_MAIN.midiMessage, bytes);
        if (this.state.outputToCoil) {
            // Widen the pitch bend range so slides can cover more than +-2 semitones.
            send(controlChangeBytes(0x65, 0x00));
            send(controlChangeBytes(0x64, 0x00));
            send(controlChangeBytes(0x06, BEND_RANGE_SEMITONES));
            send(controlChangeBytes(0x65, 0x7F));
            send(controlChangeBytes(0x64, 0x7F));
        } else {
            this.midiInput.silenceCoil();
            // A slide in progress would otherwise leave the coil's pitch bent
            send(pitchBendBytes(0));
        }
    }

    private buildKeyMap(): Map<string, number> {
        if (this.state.absoluteChordKeys) {
            // A-G aren't affected by the DE/EN Z<->Y swap, so no layout handling is needed here.
            return new Map(Object.entries(NOTE_LETTER_TO_MIDI));
        }
        const map = new Map<string, number>();
        for (const w of WHITE_KEYS) {
            map.set(displayKey(w.key, this.state.layout).toLowerCase(), w.note);
        }
        for (const b of BLACK_KEYS) {
            map.set(displayKey(b.key, this.state.layout).toLowerCase(), b.note);
        }
        // ,/./- sit right after M on the bottom row, so they continue that row naturally instead
        // of jumping up to Q/W/E - an extra way to reach the same three notes, not a replacement.
        map.set(',', map.get(displayKey('Q', this.state.layout).toLowerCase()));
        map.set('.', map.get(displayKey('W', this.state.layout).toLowerCase()));
        map.set('-', map.get(displayKey('E', this.state.layout).toLowerCase()));
        return map;
    }

    // Windows implements AltGr as a Left-Ctrl+Right-Alt chord, and Chromium/Electron doesn't
    // always synthesize the 'AltGraph' virtual modifier from that reliably (depends on how the
    // active keyboard layout gets detected) - so Control+Alt both held is treated as AltGr too,
    // not just a direct AltGraph report, since that's what physically happens on the keyboard.
    private isAltGr(ev: { getModifierState(key: string): boolean }): boolean {
        return ev.getModifierState('AltGraph')
            || (ev.getModifierState('Control') && ev.getModifierState('Alt'));
    }

    private readonly onKeyDown = (ev: KeyboardEvent) => {
        if (isTypingTarget(ev.target)) {
            // Don't hijack keystrokes meant for a text field (e.g. max_tr_pw, a playlist name)
            // just because the piano is active in the background on another tab.
            return;
        }
        this.setAltGrHeld(this.isAltGr(ev));
        if (this.interactionBlocked() || ev.repeat) {
            return;
        }
        const note = this.buildKeyMap().get(ev.key.toLowerCase());
        if (note !== undefined) {
            this.keysDown.set(ev.code, note);
            this.press(note);
        }
    };

    // What each held key started. By the time it is released it may stand for another note (AltGr, layout), and the
    // focus may be in a text field: the note has to end all the same.
    private readonly keysDown = new Map<string, number>();

    private readonly onKeyUp = (ev: KeyboardEvent) => {
        this.setAltGrHeld(this.isAltGr(ev));
        const note = this.keysDown.get(ev.code);
        if (note !== undefined) {
            this.keysDown.delete(ev.code);
            this.release(note);
        }
    };

    // Whoever leaves the window does not get to hear about the keys being released
    private readonly onBlur = () => {
        this.keysDown.clear();
        this.releaseAll();
    };

    // Notes from an external MIDI keyboard, see PianoMidiInput.
    private readonly onExternalNote = (note: number, on: boolean, velocity?: number): boolean => {
        // Also if the note would go straight to the coil otherwise. It is not played then.
        if (on && this.state.learningSplit) {
            this.setSplit(note);
            return true;
        }
        if (!on && this.state.pressedBaseNotes.has(note)) {
            this.release(note);
            return true;
        }
        // On this PC they always sound through the piano. On the coil only if the piano is active, and
        // never with multiple coils: the piano plays on all of them, but each MIDI keyboard is
        // assigned to a specific one.
        if (this.state.outputToCoil && (this.props.multicoil || !this.props.active)) {
            this.midiRecorder?.recordNote(note, on, velocity);
            return false;
        }
        if (on) {
            this.press(note, velocity);
        }
        return true;
    };

    private readonly midiHandler: PianoMidiHandler = {
        isOutputToCoil: () => this.state.outputToCoil,
        onNote: this.onExternalNote,
    };

    // Playing on this PC never touches the coil, so it should keep working even while a coil
    // connection is required for everything else (no connection, TR lock, etc.) - only actually
    // sending to the coil needs to respect that lock.
    private interactionBlocked(): boolean {
        return this.state.outputToCoil && this.props.disabled;
    }

    private press(baseNote: number, velocity?: number) {
        if (this.state.learningSplit) {
            this.setSplit(baseNote);
            return;
        }
        if (this.interactionBlocked() || this.state.pressedBaseNotes.has(baseNote)) {
            return;
        }
        this.velocities.set(baseNote, velocity);
        this.setState((s) => ({pressedBaseNotes: new Set(s.pressedBaseNotes).add(baseNote)}));
        this.heldStack.push(baseNote);
        // Any key can tap in the rhythm while recording a beat - only the timing (including how
        // long it's held) is kept, so the pitch played here is discarded and reapplied to whatever
        // note is held during playback.
        if (this.state.recordingBeat && this.isRhythmKey(baseNote)) {
            this.tapBeat(true);
        }
        const note = clampNote(baseNote + this.state.transpose);
        // Absolute chord keys always play a chord, whether or not the general Arpeggio checkbox is
        // also on - the letter keys have no meaning as single notes in this mode. Arpeggio then
        // only decides HOW the chord sounds: cycled one tone at a time, or all held at once.
        if (this.state.absoluteChordKeys) {
            if (this.state.arpeggioEnabled) {
                this.soundModeFor.set(baseNote, 'arpeggio');
                this.startArpeggio(baseNote, note);
            } else {
                this.soundModeFor.set(baseNote, 'chord');
                this.startChord(baseNote, note);
            }
            return;
        }
        if (this.state.arpeggioEnabled) {
            this.soundModeFor.set(baseNote, 'arpeggio');
            this.startArpeggio(baseNote, note);
            return;
        }
        if (this.state.beatRecordEnabled && this.isRhythmKey(baseNote)) {
            this.soundModeFor.set(baseNote, 'beat');
            this.startBeatRun(baseNote, note);
            return;
        }
        if (this.state.slideEnabled) {
            this.soundModeFor.set(baseNote, 'slide');
            if (this.monoSoundingNote !== undefined && this.monoSoundingNote !== note) {
                this.slideTo(baseNote, note);
            } else if (this.monoSoundingNote === undefined) {
                this.playNote('mono', note, true, velocity);
                this.monoOwnerBaseNote = baseNote;
                this.monoSoundingNote = note;
            }
            return;
        }
        this.soundModeFor.set(baseNote, 'normal');
        this.playNote(String(baseNote), note, true, velocity);
        this.soundingNoteFor.set(baseNote, note);
    }

    private isRhythmKey(baseNote: number) {
        const split = pianoSettings.split.value;
        return split === 0 || baseNote < split;
    }

    private setSplit(note: number) {
        pianoSettings.split.set(note);
        this.setState({learningSplit: false});
        this.forceUpdate();
    }

    private renderSplit() {
        const split = pianoSettings.split.value;
        return <label
            className={'d-flex flex-wrap align-items-center gap-2 mb-0'}
            title={tr('Keys below it tap and play the rhythm, from it upwards they play normally')}
        >
            <span>{tr('Split')}</span>
            <Form.Select
                size={'sm'}
                style={{width: 'auto'}}
                value={split}
                onChange={(ev) => {
                    this.setSplit(Number(ev.target.value));
                    // Otherwise the keys would go to the list instead of the piano
                    ev.target.blur();
                }}
            >
                <option value={0}>{tr('Off|split')}</option>
                {Array.from({length: 88}, (_, i) => i + 21).map((note) =>
                    <option key={note} value={note}>{noteName(note)}</option>)}
            </Form.Select>
            <button
                type={'button'}
                className={'btn btn-sm ' + (this.state.learningSplit ? 'btn-primary' : 'btn-secondary')}
                onClick={(ev) => {
                    ev.currentTarget.blur();
                    this.setState((s) => ({learningSplit: !s.learningSplit}));
                }}
            >{this.state.learningSplit ? tr('Press a key...') : tr('Learn')}</button>
        </label>;
    }

    private release(baseNote: number) {
        if (!this.state.pressedBaseNotes.has(baseNote)) {
            return;
        }
        if (this.state.recordingBeat && this.isRhythmKey(baseNote)) {
            this.tapBeat(false);
        }
        this.setState((s) => {
            const pressedBaseNotes = new Set(s.pressedBaseNotes);
            pressedBaseNotes.delete(baseNote);
            return {pressedBaseNotes};
        });
        const stackIndex = this.heldStack.indexOf(baseNote);
        if (stackIndex >= 0) {
            this.heldStack.splice(stackIndex, 1);
        }
        // Torn down according to however this specific key actually started sounding, not
        // whatever the mode checkboxes currently say - otherwise flipping a checkbox while a note
        // from the old mode is still held leaves it stuck on forever (nothing else ever stops it).
        const mode = this.soundModeFor.get(baseNote);
        this.soundModeFor.delete(baseNote);
        if (mode === 'arpeggio') {
            this.stopArpeggio(baseNote);
            return;
        }
        if (mode === 'beat') {
            this.stopBeatRun(baseNote);
            return;
        }
        if (mode === 'chord') {
            this.stopChord(baseNote);
            return;
        }
        if (mode === 'slide') {
            if (this.monoOwnerBaseNote === baseNote) {
                // Falling back to whichever other key is still held, if any, slides back down
                // (or up) to that note instead of just cutting off.
                const fallbackBaseNote = this.heldStack[this.heldStack.length - 1];
                if (fallbackBaseNote !== undefined) {
                    this.slideTo(fallbackBaseNote, clampNote(fallbackBaseNote + this.state.transpose));
                } else {
                    this.finishAnySlide();
                    if (this.monoSoundingNote !== undefined) {
                        this.stopNote('mono', this.monoSoundingNote);
                        this.sendMidi(pitchBendBytes(0));
                    }
                    this.monoOwnerBaseNote = undefined;
                    this.monoSoundingNote = undefined;
                }
            }
            // Releasing a key that isn't the current glide voice's owner is a no-op: while
            // slide time is on, only the most recently pressed key ever actually sounds.
            return;
        }
        const note = this.soundingNoteFor.get(baseNote);
        if (note !== undefined) {
            this.soundingNoteFor.delete(baseNote);
            this.stopNote(String(baseNote), note);
        }
    }

    private finishAnySlide() {
        if (this.slideAnimationHandle !== undefined) {
            clearInterval(this.slideAnimationHandle);
            this.slideAnimationHandle = undefined;
        }
    }

    private slideTo(newOwnerBaseNote: number, targetNote: number) {
        this.finishAnySlide();
        const fromNote = this.monoSoundingNote;
        const diff = targetNote - fromNote;
        const steps = Math.max(1, Math.round((this.beatMs() * this.state.slideFactor) / SLIDE_STEP_MS));
        let step = 0;
        this.slideAnimationHandle = setInterval(() => {
            step++;
            const progress = Math.min(1, step / steps);
            this.sendMidi(pitchBendBytes(diff * progress));
            if (!this.state.outputToCoil) {
                this.synth.setNoteFrequency('mono', fromNote + diff * progress);
            }
            if (progress >= 1) {
                this.finishAnySlide();
                this.stopNote('mono', fromNote);
                this.sendMidi(pitchBendBytes(0));
                this.playNote('mono', targetNote, true, this.velocities.get(newOwnerBaseNote));
                this.monoOwnerBaseNote = newOwnerBaseNote;
                this.monoSoundingNote = targetNote;
            }
        }, SLIDE_STEP_MS);
    }

    private startArpeggio(baseNote: number, rootNote: number) {
        const run: ArpeggioRun = {handle: undefined, index: -1, notes: []};
        const key = `arp-${baseNote}`;
        const step = () => {
            if (run.soundingNote !== undefined) {
                this.stopNote(key, run.soundingNote);
            }
            // Re-checked on every step (not just once at the initial press) so an already-running
            // arpeggio switches between major/minor as soon as AltGr is pressed or released.
            const intervals = this.altGrHeld ? ARPEGGIO_INTERVALS_MINOR : ARPEGGIO_INTERVALS_MAJOR;
            run.notes = intervals.map((offset) => clampNote(rootNote + offset));
            run.index = (run.index + 1) % run.notes.length;
            run.soundingNote = run.notes[run.index];
            this.playNote(key, run.soundingNote, true, this.velocities.get(baseNote));
        };
        step();
        run.handle = setInterval(step, this.beatMs() / this.state.arpeggioNotesPerBeat);
        this.arpeggioRuns.set(baseNote, run);
    }

    private stopArpeggio(baseNote: number) {
        const run = this.arpeggioRuns.get(baseNote);
        if (!run) {
            return;
        }
        clearInterval(run.handle);
        if (run.soundingNote !== undefined) {
            this.stopNote(`arp-${baseNote}`, run.soundingNote);
        }
        this.arpeggioRuns.delete(baseNote);
    }

    // Absolute chord keys with Arpeggio off: a plain block chord, all tones held together for as
    // long as the key is down, instead of cycled one at a time.
    private startChord(baseNote: number, rootNote: number) {
        const intervals = this.altGrHeld ? ARPEGGIO_INTERVALS_MINOR : ARPEGGIO_INTERVALS_MAJOR;
        const notes = intervals.map((offset) => clampNote(rootNote + offset));
        this.chordNotesFor.set(baseNote, notes);
        for (const chordNote of notes) {
            this.playNote(`chord-${baseNote}-${chordNote}`, chordNote, true, this.velocities.get(baseNote));
        }
    }

    private stopChord(baseNote: number) {
        const notes = this.chordNotesFor.get(baseNote);
        if (!notes) {
            return;
        }
        this.chordNotesFor.delete(baseNote);
        for (const chordNote of notes) {
            this.stopNote(`chord-${baseNote}-${chordNote}`, chordNote);
        }
    }

    // A running arpeggio already re-checks AltGr on every step by itself, but a held block chord
    // has no such loop to re-check from - so switching major/minor while it's already sounding
    // needs to explicitly retrigger it, otherwise AltGr only ever takes effect if it's already held
    // before the chord key goes down.
    private setAltGrHeld(newValue: boolean) {
        if (newValue === this.altGrHeld) {
            return;
        }
        this.altGrHeld = newValue;
        for (const [baseNote, notes] of this.chordNotesFor) {
            const rootNote = notes[0];
            for (const chordNote of notes) {
                this.stopNote(`chord-${baseNote}-${chordNote}`, chordNote);
            }
            const intervals = this.altGrHeld ? ARPEGGIO_INTERVALS_MINOR : ARPEGGIO_INTERVALS_MAJOR;
            const newNotes = intervals.map((offset) => clampNote(rootNote + offset));
            this.chordNotesFor.set(baseNote, newNotes);
            for (const chordNote of newNotes) {
                this.playNote(`chord-${baseNote}-${chordNote}`, chordNote, true, this.velocities.get(baseNote));
            }
        }
    }

    // --- Beat Record --------------------------------------------------------------------------
    // A "custom arpeggio": instead of cycling through chord tones, a held key replays the recorded
    // press/release rhythm - including how long each hit was actually held, not just its onset -
    // cycling every beatPatternBeats beats, forever, until released.

    private startBeatRun(baseNote: number, note: number) {
        const key = `beat-${baseNote}`;
        const run: BeatRun = {note, pendingTimeouts: []};
        this.beatRuns.set(baseNote, run);
        const pattern = this.state.beatPattern.length > 0 ? this.state.beatPattern : DEFAULT_BEAT_PATTERN;
        const cycleBeats = Math.max(1, this.state.beatPatternBeats);
        const scheduleCycle = () => {
            run.pendingTimeouts = [];
            const cycleMs = this.beatMs() * cycleBeats;
            for (const event of pattern) {
                const t = setTimeout(() => {
                    if (event.on) {
                        this.playNote(key, note, true, this.velocities.get(baseNote));
                    } else {
                        this.stopNote(key, note);
                    }
                }, event.offset * cycleMs);
                run.pendingTimeouts.push(t);
            }
            run.pendingTimeouts.push(setTimeout(scheduleCycle, cycleMs));
        };
        scheduleCycle();
    }

    private stopBeatRun(baseNote: number) {
        const run = this.beatRuns.get(baseNote);
        if (!run) {
            return;
        }
        for (const t of run.pendingTimeouts) {
            clearTimeout(t);
        }
        this.stopNote(`beat-${baseNote}`, run.note);
        this.beatRuns.delete(baseNote);
    }

    private toggleBeatRecording() {
        if (this.state.recordingBeat) {
            this.finishBeatRecording();
        } else {
            this.startBeatRecording();
        }
    }

    private startBeatRecording() {
        this.beatRecordStartTime = performance.now();
        this.beatRecordTaps = [];
        this.setState({recordingBeat: true});
    }

    private tapBeat(on: boolean) {
        if (!this.state.recordingBeat || this.beatRecordStartTime === undefined) {
            return;
        }
        this.beatRecordTaps.push({t: performance.now() - this.beatRecordStartTime, on});
    }

    private finishBeatRecording() {
        if (this.beatRecordStartTime === undefined) {
            this.setState({recordingBeat: false});
            return;
        }
        this.beatRecordStartTime = undefined;
        if (!this.beatRecordTaps.some((e) => e.on)) {
            // Nothing meaningful was tapped - keep whatever pattern was already recorded, if any.
            this.beatRecordTaps = [];
            this.setState({recordingBeat: false});
            return;
        }
        // The pattern starts at the first actual press, not at whenever the Record button was
        // clicked, so playback begins immediately when the key is pressed rather than after a
        // silent lead-in. If the last note tapped was still held when recording stopped, it's left
        // unreleased here too (no synthetic note-off inserted) - it just keeps sounding right up
        // to and through the pattern wrapping back to its start, instead of being muted at
        // whatever arbitrary instant the Stop button happened to be clicked. The recorded window
        // is then rescaled onto a whole number of beats (at the tempo used while recording) rather
        // than squeezed into exactly one - a tapped-in rhythm almost never spans exactly one beat,
        // and forcing it to would bunch fast taps closely enough that their attack/release ramps
        // overlap into a continuous buzz. Storing the cycle length in beats (not ms) keeps the
        // pattern sensible if the tempo changes later.
        const firstOnMs = this.beatRecordTaps.find((e) => e.on).t;
        const shifted = this.beatRecordTaps
            .filter((e) => e.t >= firstOnMs)
            .map((e) => ({t: e.t - firstOnMs, on: e.on}));
        const spanMs = Math.max(1, shifted[shifted.length - 1].t);
        const beatMsAtRecord = this.beatMs();
        const cycleBeats = Math.max(1, Math.round(spanMs / beatMsAtRecord));
        const cycleMs = cycleBeats * beatMsAtRecord;
        const pattern: BeatPatternEvent[] = shifted.map((e) => ({
            offset: Math.max(0, Math.min(0.999, e.t / cycleMs)),
            on: e.on,
        }));
        this.beatRecordTaps = [];
        this.setState({beatPattern: pattern, beatPatternBeats: cycleBeats, recordingBeat: false});
    }

    private setTranspose(newValue: number) {
        this.setState({transpose: Math.max(TRANSPOSE_MIN, Math.min(TRANSPOSE_MAX, newValue))});
    }

    private setBpm(newValue: number) {
        this.setState({bpm: Math.max(BPM_MIN, Math.min(BPM_MAX, Math.round(newValue)))});
    }

    // Typing "60" digit-by-digit briefly passes through "6", which clamping-on-every-keystroke
    // would immediately snap up to BPM_MIN (20 > 6) before the second digit could be typed - so
    // the field accepts whatever's being typed as-is and only clamps once the user is done (blur).
    private onBpmInput(raw: string) {
        if (raw === '') {
            this.setState({bpm: 0});
            return;
        }
        const parsed = Number(raw);
        if (!isNaN(parsed)) {
            this.setState({bpm: parsed});
        }
    }

    private tap() {
        const now = Date.now();
        if (
            this.tapTimestamps.length > 0 &&
            now - this.tapTimestamps[this.tapTimestamps.length - 1] > TAP_RESET_GAP_MS
        ) {
            this.tapTimestamps.length = 0;
        }
        this.tapTimestamps.push(now);
        if (this.tapTimestamps.length > TAP_HISTORY_LENGTH) {
            this.tapTimestamps.shift();
        }
        if (this.tapTimestamps.length < 2) {
            return;
        }
        let totalIntervalMs = 0;
        for (let i = 1; i < this.tapTimestamps.length; i++) {
            totalIntervalMs += this.tapTimestamps[i] - this.tapTimestamps[i - 1];
        }
        const avgIntervalMs = totalIntervalMs / (this.tapTimestamps.length - 1);
        this.setBpm(60000 / avgIntervalMs);
    }

    private setSlideFactor(value: number) {
        this.setState({slideFactor: Math.max(SLIDE_FACTOR_MIN, Math.min(SLIDE_FACTOR_MAX, value))});
    }

    private setArpeggioNotesPerBeat(value: number) {
        this.setState({
            arpeggioNotesPerBeat: Math.max(
                ARPEGGIO_NOTES_PER_BEAT_MIN,
                // Fractional values matter here (e.g. 0.5 notes/beat), so no rounding to an int.
                Math.min(ARPEGGIO_NOTES_PER_BEAT_MAX, value),
            ),
        });
    }

    // --- Metronome ---------------------------------------------------------------------------

    private setMetronomeEnabled(enabled: boolean) {
        this.setState({metronomeEnabled: enabled});
        if (enabled) {
            this.startMetronome();
        } else {
            this.stopMetronome();
        }
    }

    private setMetronomeSoundEnabled(enabled: boolean) {
        this.setState({metronomeSoundEnabled: enabled});
    }

    private setBeatsPerBar(beats: number) {
        this.metronomeBeatIndex = 0;
        this.setState({beatsPerBar: beats});
    }

    private startMetronome() {
        this.stopMetronome();
        this.metronomeBeatIndex = 0;
        this.setState({metronomeFlash: true});
        this.playMetronomeClick();
        this.metronomeHandle = setInterval(() => {
            this.metronomeBeatIndex = (this.metronomeBeatIndex + 1) % Math.max(1, this.state.beatsPerBar);
            this.setState((s) => ({metronomeFlash: !s.metronomeFlash}));
            this.playMetronomeClick();
        }, this.beatMs());
    }

    private stopMetronome() {
        if (this.metronomeHandle !== undefined) {
            clearInterval(this.metronomeHandle);
            this.metronomeHandle = undefined;
        }
        this.setState({metronomeFlash: false});
    }

    // Purely local (Web Audio) - deliberately calls the synth directly rather than going through
    // sendMidi/playNote, so this never reaches the coil regardless of the output or connection
    // state, matching a click track that's only ever meant to be heard, not played by the coil.
    private playMetronomeClick() {
        if (this.state.metronomeSoundEnabled) {
            this.synth.click(this.metronomeBeatIndex === 0);
        }
    }

    // --- MIDI Record ----------------------------------------------------------------------------

    private startMidiRecording() {
        if (this.midiRecorder || !this.state.midiRecordName.trim()) {
            return;
        }
        const bpm = Math.max(BPM_MIN, Math.min(BPM_MAX, this.state.bpm));
        this.stopMidiPlayback();
        // The recorder runs its own beat, starting with the count-in. The regular metronome would
        // be clicking out of phase with it.
        this.setMetronomeEnabled(false);
        this.props.setActive(true);
        this.setState({bpm, midiRecording: true, midiRecordStatus: ''});
        this.midiRecorder = new PianoMidiRecorder(bpm, this.state.beatsPerBar, {
            onBeat: (count, accent) => {
                this.setState({midiRecordCountIn: count});
                // The count-in is always audible, the metronome afterwards is optional
                if (count !== undefined || this.state.midiRecordMetronome) {
                    this.synth.click(accent);
                }
            },
        });
    }

    private stopMidiRecording() {
        if (!this.midiRecorder) {
            return;
        }
        const recording = this.midiRecorder.finish(this.state.midiRecordName);
        this.midiRecorder = undefined;
        this.setState({midiRecordCountIn: undefined, midiRecording: false});
        if (recording) {
            this.waitingForSavedRecording = true;
            this.setState({lastMidiRecording: recording});
            processIPC.send(IPC_CONSTANTS_TO_MAIN.midiPlaylist.saveRecording, recording);
        } else {
            this.setState({midiRecordStatus: tr('Nothing was played, no file saved')});
        }
    }

    // Plays on whichever output is currently selected, just like playing it by hand would.
    private startMidiPlayback() {
        const recording = this.state.lastMidiRecording;
        if (!recording || this.midiRecorder || this.interactionBlocked()) {
            return;
        }
        this.stopMidiPlayback();
        const msPerTick = 60000 / recording.bpm / recording.division;
        for (const {note, tick, type, velocity} of recording.events) {
            this.midiPlaybackTimeouts.push(setTimeout(() => {
                if (type === 'on') {
                    this.playNote(`recording-${note}`, note, false, velocity);
                } else {
                    this.stopNote(`recording-${note}`, note, false);
                }
            }, tick * msPerTick));
        }
        const lastTick = recording.events[recording.events.length - 1].tick;
        this.midiPlaybackTimeouts.push(setTimeout(() => this.stopMidiPlayback(), lastTick * msPerTick + 1));
        this.setState({playingMidiRecording: true});
    }

    private stopMidiPlayback() {
        if (this.midiPlaybackTimeouts.length === 0) {
            return;
        }
        this.midiPlaybackTimeouts.forEach((t) => clearTimeout(t));
        this.midiPlaybackTimeouts = [];
        for (const key of [...this.soundingVoices.keys()]) {
            if (key.startsWith('recording-')) {
                this.endVoice(key);
            }
        }
        this.setState({playingMidiRecording: false});
    }

    // --- Autonomous mode -----------------------------------------------------------------------
    // Generates its own melody with no key presses needed, once Play is pressed - a simple random
    // walk across a scale-degree range: mostly small stepwise moves for a singable line, with an
    // occasional larger jump (the randomness knob) for real aleatoric character, plus a small
    // fixed chance of a rest so it isn't a nonstop stream of notes.

    private setAutonomousEnabled(enabled: boolean) {
        this.setState({autonomousEnabled: enabled});
        if (!enabled) {
            this.stopAutonomous();
        }
    }

    private toggleAutonomousPlaying() {
        if (this.state.autonomousPlaying) {
            this.stopAutonomous();
        } else {
            this.startAutonomous();
        }
    }

    private autonomousScaleStepCount(): number {
        return SCALES[this.state.autonomousScale].intervals.length * this.state.autonomousRangeOctaves;
    }

    private startAutonomous() {
        this.stopAutonomous();
        // Start roughly in the middle of the range rather than at its bottom edge.
        this.autonomousPositionIndex = Math.floor(this.autonomousScaleStepCount() / 2);
        this.setState({autonomousPlaying: true});
        const stepMs = this.beatMs() / this.state.autonomousDensity;
        this.autonomousStep();
        this.autonomousHandle = setInterval(() => this.autonomousStep(), stepMs);
    }

    private stopAutonomous() {
        if (this.autonomousHandle !== undefined) {
            clearInterval(this.autonomousHandle);
            this.autonomousHandle = undefined;
        }
        if (this.autonomousHoldHandle !== undefined) {
            clearTimeout(this.autonomousHoldHandle);
            this.autonomousHoldHandle = undefined;
        }
        this.finishAutonomousGlide();
        if (this.autonomousSoundingNote !== undefined) {
            this.stopNote('auto', this.autonomousSoundingNote);
            this.autonomousSoundingNote = undefined;
        }
        // Harmless if droid mode never actually bent the pitch - only resets anything left mid-bend.
        this.sendMidi(pitchBendBytes(0));
        this.setState({autonomousPlaying: false});
    }

    private autonomousStep() {
        this.finishAutonomousGlide();
        const stepMs = this.beatMs() / this.state.autonomousDensity;
        if (Math.random() < AUTONOMOUS_REST_PROBABILITY) {
            if (this.autonomousSoundingNote !== undefined) {
                this.stopNote('auto', this.autonomousSoundingNote);
                this.sendMidi(pitchBendBytes(0));
                this.autonomousSoundingNote = undefined;
            }
            return;
        }
        const stepCount = Math.max(1, this.autonomousScaleStepCount());
        if (Math.random() < this.state.autonomousRandomness) {
            this.autonomousPositionIndex = Math.floor(Math.random() * stepCount);
        } else {
            const delta = (1 + Math.floor(Math.random() * 2)) * (Math.random() < 0.5 ? -1 : 1);
            this.autonomousPositionIndex = Math.max(0, Math.min(stepCount - 1, this.autonomousPositionIndex + delta));
        }
        const intervals = SCALES[this.state.autonomousScale].intervals;
        const octave = Math.floor(this.autonomousPositionIndex / intervals.length);
        const degree = this.autonomousPositionIndex % intervals.length;
        const note = clampNote(60 + this.state.autonomousRoot + octave * 12 + intervals[degree] + this.state.transpose);
        const holdMs = Math.max(20, stepMs * AUTONOMOUS_NOTE_HOLD_FRACTION);
        if (this.state.autonomousDroidMode && this.autonomousSoundingNote !== undefined) {
            // The sliding, warbling transition between pitches is what actually reads as "droid",
            // more than the pitches themselves - so glide continuously instead of retriggering.
            this.autonomousGlideTo(this.autonomousSoundingNote, note, holdMs);
            return;
        }
        if (this.autonomousSoundingNote !== undefined) {
            this.stopNote('auto', this.autonomousSoundingNote);
        }
        this.playNote('auto', note);
        this.autonomousSoundingNote = note;
        if (!this.state.autonomousDroidMode) {
            this.autonomousHoldHandle = setTimeout(() => {
                if (this.autonomousSoundingNote === note) {
                    this.stopNote('auto', note);
                    this.autonomousSoundingNote = undefined;
                }
            }, holdMs);
        }
    }

    // Reuses the same channel-wide MIDI pitch-bend approach as the manual Slide feature's
    // slideTo(), just driving a different voice ('auto' instead of 'mono').
    private autonomousGlideTo(fromNote: number, toNote: number, durationMs: number) {
        this.finishAutonomousGlide();
        const diff = toNote - fromNote;
        const steps = Math.max(1, Math.round(durationMs / SLIDE_STEP_MS));
        let step = 0;
        this.autonomousGlideHandle = setInterval(() => {
            step++;
            const progress = Math.min(1, step / steps);
            this.sendMidi(pitchBendBytes(diff * progress));
            if (!this.state.outputToCoil) {
                this.synth.setNoteFrequency('auto', fromNote + diff * progress);
            }
            if (progress >= 1) {
                this.finishAutonomousGlide();
                this.stopNote('auto', fromNote);
                this.sendMidi(pitchBendBytes(0));
                this.playNote('auto', toNote);
                this.autonomousSoundingNote = toNote;
            }
        }, SLIDE_STEP_MS);
    }

    private finishAutonomousGlide() {
        if (this.autonomousGlideHandle !== undefined) {
            clearInterval(this.autonomousGlideHandle);
            this.autonomousGlideHandle = undefined;
        }
    }

    private applyAutonomousPreset(preset: AutonomousPreset) {
        this.setState({
            autonomousDensity: preset.density,
            autonomousDroidMode: preset.droidMode,
            autonomousPresetName: preset.name,
            autonomousRandomness: preset.randomness,
            autonomousRangeOctaves: preset.rangeOctaves,
            autonomousRoot: preset.root,
            autonomousScale: preset.scale as AutonomousScale,
            bpm: preset.bpm,
        });
    }

    private saveAutonomousPreset() {
        const name = this.state.newAutonomousPresetName.trim();
        if (!name) {
            return;
        }
        const preset: AutonomousPreset = {
            bpm: this.state.bpm,
            density: this.state.autonomousDensity,
            droidMode: this.state.autonomousDroidMode,
            name,
            randomness: this.state.autonomousRandomness,
            rangeOctaves: this.state.autonomousRangeOctaves,
            root: this.state.autonomousRoot,
            scale: this.state.autonomousScale,
        };
        const withoutSameName = this.props.autonomousPresets.filter((p) => p.name !== name);
        processIPC.send(IPC_CONSTANTS_TO_MAIN.setAutonomousPresets, [...withoutSameName, preset]);
        this.setState({autonomousPresetName: name, newAutonomousPresetName: ''});
    }

    private deleteAutonomousPreset(name: string) {
        processIPC.send(
            IPC_CONSTANTS_TO_MAIN.setAutonomousPresets,
            this.props.autonomousPresets.filter((p) => p.name !== name),
        );
        if (this.state.autonomousPresetName === name) {
            this.setState({autonomousPresetName: ''});
        }
    }

    // --- Loop station --------------------------------------------------------------------------
    // Classic looper workflow: the first recorded layer's length becomes the fixed loop length;
    // every layer after that records for exactly one loop cycle, phase-aligned to the shared loop
    // clock regardless of exactly when the user clicked Record, then starts looping automatically
    // alongside whatever's already playing (overdub).

    private recordLoopEvent(note: number, on: boolean, velocity?: number) {
        if (!this.loopRecording) {
            return;
        }
        const now = performance.now();
        if (this.loopLengthMs === undefined) {
            // First layer: the loop's own timing reference is the first note actually played,
            // not the moment the Record button was clicked - so any lead-in silence before the
            // performer starts playing doesn't get baked into the loop length.
            if (this.recordStartTime === undefined) {
                if (!on) {
                    return;
                }
                this.recordStartTime = now;
            }
            this.currentRecordingEvents.push({note, offsetMs: now - this.recordStartTime, on, velocity});
            this.firstLayerLastEventTime = now;
            return;
        }
        if (this.recordStartTime === undefined) {
            return;
        }
        const offsetMs = (now - this.loopStartTime) % this.loopLengthMs;
        this.currentRecordingEvents.push({note, offsetMs, on, velocity});
    }

    private setLoopStationEnabled(enabled: boolean) {
        this.loopStationEnabled = enabled;
        this.setState({loopStationEnabled: enabled});
        if (!enabled) {
            if (this.loopRecording) {
                this.finishRecordingLayer();
            }
            this.stopLoopPlayback();
        } else if (this.loopLengthMs !== undefined) {
            this.scheduleLoopCycle();
        }
    }

    private toggleLoopRecording() {
        if (this.loopRecording) {
            this.finishRecordingLayer();
        } else {
            this.startRecordingLayer();
        }
    }

    private startRecordingLayer() {
        if (!this.loopStationEnabled || this.loopRecording) {
            return;
        }
        this.currentRecordingEvents = [];
        this.loopRecording = true;
        this.setState({loopRecording: true});
        if (this.loopLengthMs !== undefined) {
            // Overdub: starts immediately, phase-aligned to the shared loop clock, and auto-closes
            // after exactly one cycle - no need to click Record twice.
            this.recordStartTime = performance.now();
            this.recordAutoStopHandle = setTimeout(() => this.finishRecordingLayer(), this.loopLengthMs);
        } else {
            // First layer: recordStartTime is set lazily, on the first note actually played (see
            // recordLoopEvent) - not here.
            this.recordStartTime = undefined;
            this.firstLayerLastEventTime = undefined;
        }
    }

    private finishRecordingLayer() {
        if (!this.loopRecording) {
            return;
        }
        if (this.recordAutoStopHandle !== undefined) {
            clearTimeout(this.recordAutoStopHandle);
            this.recordAutoStopHandle = undefined;
        }
        const isFirstLayer = this.loopLengthMs === undefined;
        if (isFirstLayer && this.recordStartTime === undefined) {
            // Stopped without ever playing a note - nothing to close into a loop.
            this.currentRecordingEvents = [];
            this.loopRecording = false;
            this.setState({loopRecording: false});
            return;
        }
        const events = this.currentRecordingEvents;
        this.currentRecordingEvents = [];
        if (isFirstLayer) {
            // The loop ends at the last recorded event - normally a release - rather than
            // whenever the performer got around to clicking Stop, trimming trailing silence too.
            const endTime = this.firstLayerLastEventTime ?? performance.now();
            this.loopLengthMs = Math.max(200, endTime - this.recordStartTime);
            this.loopStartTime = this.recordStartTime;
            this.firstLayerLastEventTime = undefined;
            this.setState({loopLengthMs: this.loopLengthMs});
        }
        this.recordStartTime = undefined;
        this.loopRecording = false;
        this.loopLayers.push({events, id: this.nextLoopLayerId++, muted: false});
        this.setState({loopRecording: false});
        this.syncLoopLayersState();
        this.scheduleLoopCycle();
    }

    // Muting/deleting a layer clears its pending scheduled timeouts (via scheduleLoopCycle's own
    // reset), including whatever note-off was going to silence its currently-sounding note - so
    // without this, that note is left stuck on for good. Silencing every note the layer could ever
    // play is a bit of a blunt hammer, but stopNote() on an inactive key is a harmless no-op.
    private silenceLayer(layer: LoopLayer) {
        for (const note of new Set(layer.events.map((e) => e.note))) {
            this.stopNote(`loop-${layer.id}-${note}`, note, false);
        }
    }

    private toggleLayerMute(id: number) {
        const layer = this.loopLayers.find((l) => l.id === id);
        if (!layer) {
            return;
        }
        layer.muted = !layer.muted;
        if (layer.muted) {
            this.silenceLayer(layer);
        }
        this.syncLoopLayersState();
        this.scheduleLoopCycle();
    }

    private deleteLayer(id: number) {
        const layer = this.loopLayers.find((l) => l.id === id);
        if (layer) {
            this.silenceLayer(layer);
        }
        this.loopLayers = this.loopLayers.filter((l) => l.id !== id);
        this.syncLoopLayersState();
        if (this.loopLayers.length === 0) {
            this.resetLoopStation();
        } else {
            this.scheduleLoopCycle();
        }
    }

    private resetLoopStation() {
        if (this.loopRecording) {
            this.finishRecordingLayer();
        }
        this.stopLoopPlayback();
        this.loopLayers = [];
        this.loopLengthMs = undefined;
        this.loopStartTime = undefined;
        this.setState({loopLayersView: [], loopLengthMs: undefined});
    }

    private syncLoopLayersState() {
        this.setState({
            loopLayersView: this.loopLayers.map((l) => (
                {id: l.id, muted: l.muted, noteCount: l.events.filter((e) => e.on).length}
            )),
        });
    }

    private clearLoopSchedule() {
        for (const t of this.loopScheduleTimeouts) {
            clearTimeout(t);
        }
        this.loopScheduleTimeouts = [];
    }

    private stopLoopPlayback() {
        this.clearLoopSchedule();
        // Silence anything currently sounding from loop playback specifically.
        for (const layer of this.loopLayers) {
            for (const ev of layer.events) {
                if (ev.on) {
                    this.stopNote(`loop-${layer.id}-${ev.note}`, ev.note, false);
                }
            }
        }
    }

    private scheduleLoopCycle() {
        this.clearLoopSchedule();
        if (this.loopLengthMs === undefined || !this.loopStationEnabled) {
            return;
        }
        for (const layer of this.loopLayers) {
            if (layer.muted) {
                continue;
            }
            for (const ev of layer.events) {
                const key = `loop-${layer.id}-${ev.note}`;
                const timeout = setTimeout(() => {
                    if (ev.on) {
                        this.playNote(key, ev.note, false, ev.velocity);
                    } else {
                        this.stopNote(key, ev.note, false);
                    }
                }, ev.offsetMs);
                this.loopScheduleTimeouts.push(timeout);
            }
        }
        const nextCycle = setTimeout(() => this.scheduleLoopCycle(), this.loopLengthMs);
        this.loopScheduleTimeouts.push(nextCycle);
    }

    private makeControls(): React.ReactNode {
        const step = (label: string, title: string, semitones: number) => <button
            type={'button'}
            className={'btn btn-secondary btn-sm'}
            title={title}
            aria-label={title}
            onClick={() => this.setTranspose(this.state.transpose + semitones)}
        >{label}</button>;
        return <div className={'tt-piano-controls'}>
            <div className={'fx-tool-group'}>
                <Form.Check
                    type={'switch'}
                    id={'piano-active-toggle'}
                    label={tr('Keyboard piano')}
                    title={tr('Play with the computer keyboard. Keeps working after switching to another tab.')}
                    checked={this.props.active}
                    onChange={(ev) => this.props.setActive(ev.target.checked)}
                />
                <Form.Check
                    type={'switch'}
                    id={'piano-output-to-coil'}
                    label={tr('Output to coil')}
                    title={tr('Off: everything is only heard on this PC. On: notes go to the coil, including those of the MIDI keyboard.')}
                    checked={this.state.outputToCoil}
                    onChange={(ev) => this.setState({outputToCoil: ev.target.checked})}
                />
                <Form.Check
                    type={'switch'}
                    id={'piano-velocity'}
                    label={tr('Velocity')}
                    title={tr('On: notes of a MIDI keyboard are as loud as they are struck. Off: all at full level.')}
                    checked={pianoSettings.velocity.value}
                    onChange={(ev) => pianoSettings.velocity.set(ev.target.checked)}
                />
                <button
                    type={'button'}
                    className={'btn btn-secondary btn-sm'}
                    title={tr('Ends all notes, the loop, arpeggios and the autonomous mode')}
                    onClick={() => this.allNotesOff()}
                >
                    {tr('All notes off')}
                </button>
                <button
                    type={'button'}
                    className={'btn btn-secondary btn-sm'}
                    onClick={() => this.setState({soundOpen: true})}
                >
                    {tr('Sound')}
                </button>
                {this.state.soundOpen && <SoundDialog close={() => this.setState({soundOpen: false})}/>}
            </div>
            <div className={'fx-tool-group'} role={'group'} aria-label={tr('Transpose')}>
                {step('−12', tr('One octave down'), -OCTAVE_SEMITONES)}
                {step('−1', tr('One semitone down'), -1)}
                <span className={'tt-piano-transpose-value'} title={tr('Transposed by this many semitones')}>
                    {this.state.transpose > 0 ? '+' : ''}{this.state.transpose}
                </span>
                {step('+1', tr('One semitone up'), 1)}
                {step('+12', tr('One octave up'), OCTAVE_SEMITONES)}
            </div>
            <div className={'fx-tool-group'}>
                {this.makeBpmInput()}
                <button
                    type={'button'}
                    className={'btn btn-secondary btn-sm'}
                    disabled={this.state.midiRecording}
                    title={tr('Tap the tempo')}
                    onClick={() => this.tap()}
                >
                    {tr('Tap')}
                </button>
                <Form.Select
                    size={'sm'}
                    style={{width: '5em'}}
                    aria-label={tr('Time signature')}
                    title={tr('Time signature - which beat in the bar the metronome accents.')}
                    value={this.state.beatsPerBar}
                    onChange={(ev) => this.setBeatsPerBar(Number(ev.target.value))}
                >
                    {TIME_SIGNATURES.map((sig) => <option key={sig.label} value={sig.beats}>{sig.label}</option>)}
                </Form.Select>
                <Form.Check
                    type={'switch'}
                    id={'piano-metronome'}
                    disabled={this.state.midiRecording}
                    label={tr('Metronome')}
                    checked={this.state.metronomeEnabled}
                    onChange={(ev) => this.setMetronomeEnabled(ev.target.checked)}
                />
                <span className={'tt-piano-metronome-dot' + (this.state.metronomeFlash ? ' active' : '')}/>
                <Form.Check
                    type={'checkbox'}
                    id={'piano-metronome-sound'}
                    label={tr('Click')}
                    title={tr('Audible click - local only, never sent to the coil.')}
                    checked={this.state.metronomeSoundEnabled}
                    onChange={(ev) => this.setMetronomeSoundEnabled(ev.target.checked)}
                />
            </div>
        </div>;
    }

    private makeBpmInput(id?: string) {
        return <label className={'fx-unit-field'} title={tr('Tempo. Also drives slides, arpeggios and the count-in.')}>
            <Form.Control
                type={'number'}
                size={'sm'}
                id={id}
                style={{width: '4.6em'}}
                disabled={this.state.midiRecording}
                value={this.state.bpm || ''}
                onChange={(ev) => this.onBpmInput(ev.target.value)}
                onBlur={() => this.setBpm(this.state.bpm)}
            />
            BPM
        </label>;
    }

    // The settings beside the keyboard. A lamp marks the ones doing something, so that a loop or the
    // autonomous mode still running is visible while looking at another page.
    private makeModules(): React.ReactNode {
        const modules: Array<{ key: PianoModule, name: string, active: boolean }> = [
            {
                active: this.state.slideEnabled || this.state.arpeggioEnabled || this.state.beatRecordEnabled ||
                    this.state.absoluteChordKeys,
                key: 'play',
                name: tr('Play|module'),
            },
            {key: 'record', name: tr('Record|module'), active: this.state.midiRecording || this.state.playingMidiRecording},
            {key: 'loop', name: tr('Loop'), active: this.state.loopStationEnabled},
            {key: 'auto', name: tr('Auto'), active: this.state.autonomousPlaying},
        ];
        return <div className={'fx-piano-modules'}>
            <div className={'fx-seg'} role={'tablist'}>
                {modules.map(({active, key, name}) => <button
                    type={'button'}
                    role={'tab'}
                    key={key}
                    id={'piano-module-' + key}
                    aria-selected={this.state.module === key}
                    onClick={() => this.setState({module: key})}
                >{name}{active && <span className={'fx-lamp live'}/>}</button>)}
            </div>
            <div className={'fx-piano-module'}>
                {this.state.module === 'play' && this.makePlaySection()}
                {this.state.module === 'record' && this.makeMidiRecordSection()}
                {this.state.module === 'loop' && this.makeLoopStation()}
                {this.state.module === 'auto' && this.makeAutonomousSection()}
            </div>
        </div>;
    }

    private makePlaySection(): React.ReactNode {
        return <>
            <MidiSourceSelect className={'fx-module-row'} label={tr('MIDI input')} coil={this.props.coil}/>
            <div className={'fx-module-row'}>
                <div>
                    <Form.Check
                        type={'switch'}
                        id={'piano-slide-time'}
                        label={tr('Slide time')}
                        checked={this.state.slideEnabled}
                        onChange={(ev) => this.setState({slideEnabled: ev.target.checked})}
                    />
                    <p>{tr('Glides from note to note')}</p>
                </div>
                <label className={'fx-unit-field'} title={tr('Slide duration = beat length x this factor')}>
                    <Form.Control
                        type={'number'}
                        size={'sm'}
                        step={0.1}
                        min={SLIDE_FACTOR_MIN}
                        max={SLIDE_FACTOR_MAX}
                        style={{width: '4.5em'}}
                        value={this.state.slideFactor}
                        onChange={(ev) => this.setSlideFactor(Number(ev.target.value))}
                    />
                    {tr('beats')}
                </label>
            </div>
            <div className={'fx-module-row'}>
                <div>
                    <Form.Check
                        type={'switch'}
                        id={'piano-arpeggio'}
                        label={tr('Arpeggio')}
                        checked={this.state.arpeggioEnabled}
                        onChange={(ev) => this.setState({arpeggioEnabled: ev.target.checked})}
                    />
                    <p>{tr('Major, with AltGr minor')}</p>
                </div>
                <label className={'fx-unit-field'} title={tr('Arpeggio notes per beat')}>
                    <Form.Control
                        type={'number'}
                        size={'sm'}
                        min={ARPEGGIO_NOTES_PER_BEAT_MIN}
                        max={ARPEGGIO_NOTES_PER_BEAT_MAX}
                        step={ARPEGGIO_NOTES_PER_BEAT_STEP}
                        style={{width: '4.5em'}}
                        value={this.state.arpeggioNotesPerBeat}
                        onChange={(ev) => this.setArpeggioNotesPerBeat(Number(ev.target.value))}
                    />
                    {tr('per beat')}
                </label>
            </div>
            <div className={'fx-module-row'}>
                <div>
                    <Form.Check
                        type={'switch'}
                        id={'piano-beat-record'}
                        label={tr('Beat Record')}
                        title={tr('Records a press/release rhythm (with durations) that then repeats while a key is held - a custom arpeggio.')}
                        checked={this.state.beatRecordEnabled}
                        onChange={(ev) => this.setState({beatRecordEnabled: ev.target.checked})}
                    />
                    <p>{tr('Repeats a tapped rhythm while a key is held')}</p>
                </div>
                {this.state.beatRecordEnabled && <div className={'fx-tool-group flex-wrap'}>
                    <RecordButton active={this.state.recordingBeat} onClick={() => this.toggleBeatRecording()}>
                        {this.state.recordingBeat ? tr('Stop') : tr('Record Beat')}
                    </RecordButton>
                    {this.state.recordingBeat && <button
                        type={'button'}
                        className={'btn btn-primary btn-sm'}
                        onClick={() => this.tapBeat(true)}
                    >
                        {tr('Tap')}
                    </button>}
                    {this.renderSplit()}
                </div>}
            </div>
            <div className={'fx-module-row'}>
                <div>
                    <Form.Check
                        type={'switch'}
                        id={'piano-absolute-chord-keys'}
                        label={tr('Absolute chord keys')}
                        title={tr('A-G play the same-named chord directly (key C plays a C chord) instead of following the normal keyboard layout. Hold AltGr for minor instead of major. Played as a block chord, or cycled one tone at a time if Arpeggio is also on.')}
                        checked={this.state.absoluteChordKeys}
                        onChange={(ev) => this.setState({absoluteChordKeys: ev.target.checked})}
                    />
                    <p>{tr('Keys A to G play the chord of that name')}</p>
                </div>
            </div>
            <div className={'fx-module-row'}>
                <span>{tr('Keyboard layout')}</span>
                <Form.Select
                    size={'sm'}
                    style={{width: '11em'}}
                    aria-label={tr('Keyboard layout')}
                    value={this.state.layout}
                    onChange={(ev) => this.setState({layout: ev.target.value as KeyboardLayout})}
                >
                    <option value={'en'}>{tr('English (QWERTY)')}</option>
                    <option value={'de'}>{tr('German (QWERTZ)')}</option>
                </Form.Select>
            </div>
        </>;
    }

    private makeMidiRecordSection(): React.ReactNode {
        const recording = this.state.midiRecording;
        const hasName = this.state.midiRecordName.trim().length > 0;
        const status = (() => {
            if (!recording) {
                return this.state.midiRecordStatus || (hasName ? '' : tr('Enter a file name to record'));
            } else if (this.state.midiRecordCountIn !== undefined) {
                return tr('Count-in...');
            } else {
                return tr('Recording - play now');
            }
        })();
        return <>
            <Form.Control
                type={'text'}
                size={'sm'}
                id={'piano-midi-record-name'}
                aria-label={tr('File name')}
                placeholder={tr('File name')}
                maxLength={100}
                disabled={recording}
                value={this.state.midiRecordName}
                onChange={(ev) => this.setState({midiRecordName: ev.target.value, midiRecordStatus: ''})}
            />
            <div className={'fx-module-row'}>
                <span>{tr('Tempo')}</span>
                {this.makeBpmInput('piano-midi-record-bpm')}
            </div>
            <Form.Check
                type={'switch'}
                id={'piano-midi-record-metronome'}
                label={tr('Metronome while recording')}
                title={tr('The 4-beat count-in is always audible. Clicks are never sent to the coil.')}
                checked={this.state.midiRecordMetronome}
                onChange={(ev) => this.setState({midiRecordMetronome: ev.target.checked})}
            />
            <div className={'fx-tool-group'}>
                <RecordButton
                    id={'piano-midi-record-button'}
                    active={recording}
                    disabled={!recording && !hasName}
                    onClick={() => recording ? this.stopMidiRecording() : this.startMidiRecording()}
                >
                    {recording ? tr('Stop & save') : tr('Record')}
                </RecordButton>
                {this.state.lastMidiRecording && <button
                    type={'button'}
                    id={'piano-midi-record-play'}
                    className={'btn btn-secondary btn-sm'}
                    title={tr('Plays the last recording, on the coil or only on this PC depending on the output switch')}
                    disabled={recording || (!this.state.playingMidiRecording && this.interactionBlocked())}
                    onClick={() => this.state.playingMidiRecording ? this.stopMidiPlayback() : this.startMidiPlayback()}
                >
                    {this.state.playingMidiRecording ? <StopFill/> : <PlayFill/>}
                    {' '}{this.state.playingMidiRecording ? tr('Stop') : tr('Play')}
                </button>}
            </div>
            <p id={'piano-midi-record-status'} role={'status'}>{status}</p>
            {!recording && <p>{tr('Starts after a count-in of four beats. The file ends up in the MIDI playlist archive.')}</p>}
        </>;
    }

    private makeLoopStation(): React.ReactNode {
        const recordLabel = this.state.loopRecording
            ? tr('Recording')
            : (this.state.loopLengthMs === undefined ? tr('Record') : tr('Overdub'));
        return <>
            <Form.Check
                type={'switch'}
                id={'piano-loop-station'}
                label={tr('Loop Station')}
                checked={this.state.loopStationEnabled}
                onChange={(ev) => this.setLoopStationEnabled(ev.target.checked)}
            />
            {!this.state.loopStationEnabled && <p>
                {tr('Records what you play and repeats it, with as many layers on top as you like.')}
            </p>}
            {this.state.loopStationEnabled && <div className={'fx-tool-group'}>
                <RecordButton active={this.state.loopRecording} onClick={() => this.toggleLoopRecording()}>
                    {recordLabel}
                </RecordButton>
                <button
                    type={'button'}
                    className={'btn btn-secondary btn-sm'}
                    disabled={this.state.loopLayersView.length === 0}
                    onClick={() => this.resetLoopStation()}
                >
                    {tr('Clear all')}
                </button>
                {this.state.loopLengthMs !== undefined &&
                    <span className={'fx-num'}>{(this.state.loopLengthMs / 1000).toFixed(1)} s</span>}
            </div>}
            {this.state.loopStationEnabled && this.state.loopLayersView.map((layer, index) => (
                <div key={layer.id} className={'fx-module-row tt-piano-loop-layer' + (layer.muted ? ' muted' : '')}>
                    <span>
                        {tr('Layer {number}', {number: index + 1})}{' '}
                        <small>{tr('{count} notes', {count: layer.noteCount})}</small>
                    </span>
                    <div className={'fx-tool-group'}>
                        <button
                            type={'button'}
                            className={'btn btn-secondary btn-sm'}
                            aria-pressed={layer.muted}
                            onClick={() => this.toggleLayerMute(layer.id)}
                        >
                            {layer.muted ? tr('Unmute') : tr('Mute')}
                        </button>
                        <button
                            type={'button'}
                            className={'fx-icon-btn small danger'}
                            title={tr('Delete layer {number}', {number: index + 1})}
                            aria-label={tr('Delete layer {number}', {number: index + 1})}
                            onClick={() => this.deleteLayer(layer.id)}
                        >
                            <Trash/>
                        </button>
                    </div>
                </div>
            ))}
        </>;
    }

    private makeAutonomousSection(): React.ReactNode {
        const field = (label: string, control: React.ReactNode) => <div className={'fx-module-row'}>
            <span>{label}</span>
            {control}
        </div>;
        const number = (label: string, value: number, min: number, max: number, step: number, set: (v: number) => any) =>
            field(label, <Form.Control
                type={'number'}
                size={'sm'}
                aria-label={label}
                min={min}
                max={max}
                step={step}
                style={{width: '5em'}}
                value={value}
                onChange={(ev) => set(Math.max(min, Math.min(max, Number(ev.target.value))))}
            />);
        return <>
            <div className={'fx-module-row'}>
                <Form.Check
                    type={'switch'}
                    id={'piano-autonomous-enabled'}
                    label={tr('Autonomous mode')}
                    checked={this.state.autonomousEnabled}
                    onChange={(ev) => this.setAutonomousEnabled(ev.target.checked)}
                />
                {this.state.autonomousEnabled && <button
                    type={'button'}
                    className={'btn btn-sm ' + (this.state.autonomousPlaying ? 'btn-secondary' : 'btn-primary')}
                    onClick={() => this.toggleAutonomousPlaying()}
                >
                    {this.state.autonomousPlaying ? <><StopFill/> {tr('Stop')}</> : <><PlayFill/> {tr('Play')}</>}
                </button>}
            </div>
            {!this.state.autonomousEnabled && <p>
                {tr('Makes up its own melody. No key presses needed once Play is pressed.')}
            </p>}
            {this.state.autonomousEnabled && <>
                {field(tr('Preset'), <div className={'fx-tool-group'}>
                    <Form.Select
                        size={'sm'}
                        style={{width: '10.5em'}}
                        aria-label={tr('Preset')}
                        value={this.state.autonomousPresetName}
                        onChange={(ev) => {
                            const preset = [...BUILT_IN_AUTONOMOUS_PRESETS, ...this.props.autonomousPresets]
                                .find((p) => p.name === ev.target.value);
                            if (preset) {
                                this.applyAutonomousPreset(preset);
                            }
                        }}
                    >
                        <option value={''}>{tr('Custom')}</option>
                        <optgroup label={tr('Built-in')}>
                            {BUILT_IN_AUTONOMOUS_PRESETS.map((p) => (
                                <option key={p.name} value={p.name}>{tr(p.name)}</option>
                            ))}
                        </optgroup>
                        {this.props.autonomousPresets.length > 0 && <optgroup label={tr('Saved|presets')}>
                            {this.props.autonomousPresets.map((p) => (
                                <option key={p.name} value={p.name}>{p.name}</option>
                            ))}
                        </optgroup>}
                    </Form.Select>
                    {this.props.autonomousPresets.some((p) => p.name === this.state.autonomousPresetName) && <button
                        type={'button'}
                        className={'fx-icon-btn small danger'}
                        title={tr('Delete preset')}
                        aria-label={tr('Delete preset')}
                        onClick={() => this.deleteAutonomousPreset(this.state.autonomousPresetName)}
                    >
                        <Trash/>
                    </button>}
                </div>)}
                {field(tr('Scale|music'), <div className={'fx-tool-group'}>
                    <Form.Select
                        size={'sm'}
                        style={{width: '4.8em'}}
                        aria-label={tr('Root note')}
                        value={this.state.autonomousRoot}
                        onChange={(ev) => this.setState({autonomousRoot: Number(ev.target.value)})}
                    >
                        {NOTE_NAMES.map((name, i) => <option key={name} value={i}>{name}</option>)}
                    </Form.Select>
                    <Form.Select
                        size={'sm'}
                        style={{width: '8.5em'}}
                        aria-label={tr('Scale|music')}
                        value={this.state.autonomousScale}
                        onChange={(ev) => this.setState({autonomousScale: ev.target.value as AutonomousScale})}
                    >
                        {Object.entries(SCALES).map(([key, scale]) => (
                            <option key={key} value={key}>{tr(scale.label)}</option>
                        ))}
                    </Form.Select>
                </div>)}
                {number(
                    tr('Notes per beat'), this.state.autonomousDensity,
                    AUTONOMOUS_DENSITY_MIN, AUTONOMOUS_DENSITY_MAX, AUTONOMOUS_DENSITY_STEP,
                    (autonomousDensity) => this.setState({autonomousDensity}),
                )}
                {number(
                    tr('Range in octaves'), this.state.autonomousRangeOctaves,
                    AUTONOMOUS_RANGE_OCTAVES_MIN, AUTONOMOUS_RANGE_OCTAVES_MAX, 1,
                    (autonomousRangeOctaves) => this.setState({autonomousRangeOctaves}),
                )}
                {number(
                    tr('Randomness, 0 to 1'), this.state.autonomousRandomness, 0, 1, AUTONOMOUS_RANDOMNESS_STEP,
                    (autonomousRandomness) => this.setState({autonomousRandomness}),
                )}
                <Form.Check
                    type={'switch'}
                    id={'piano-autonomous-droid'}
                    label={tr('Droid mode')}
                    title={tr('Glides continuously between notes instead of retriggering discretely, for an R2D2-style warble.')}
                    checked={this.state.autonomousDroidMode}
                    onChange={(ev) => this.setState({autonomousDroidMode: ev.target.checked})}
                />
                <div className={'fx-form-device'}>
                    <Form.Control
                        type={'text'}
                        size={'sm'}
                        placeholder={tr('New preset name')}
                        value={this.state.newAutonomousPresetName}
                        onChange={(ev) => this.setState({newAutonomousPresetName: ev.target.value})}
                    />
                    <button
                        type={'button'}
                        className={'btn btn-secondary btn-sm'}
                        disabled={this.state.newAutonomousPresetName.trim().length === 0}
                        onClick={() => this.saveAutonomousPreset()}
                    >
                        {tr('Save preset')}
                    </button>
                </div>
            </>}
        </>;
    }

    public render(): React.ReactNode {
        if (!this.props.visible) {
            // Stays mounted (so listeners/state survive switching tabs) but renders nothing.
            return null;
        }
        const blackByIndex = new Map(BLACK_KEYS.map((b) => [b.afterWhiteIndex, b]));
        return <div className={'tt-piano-panel'}>
            {this.makeControls()}
            {this.makeModules()}
            <div className={'tt-piano-keyboard'}>
                {this.state.midiRecordCountIn !== undefined &&
                    <span className={'tt-piano-count-in'}>{this.state.midiRecordCountIn}</span>}
                {WHITE_KEYS.map((w, i) => {
                    const black = blackByIndex.get(i);
                    return <div className={'tt-piano-white-slot'} key={w.note}>
                        <div
                            className={
                                'tt-piano-white-key' + (this.state.pressedBaseNotes.has(w.note) ? ' active' : '')
                            }
                            onMouseDown={(ev) => {
                                this.setAltGrHeld(this.isAltGr(ev));
                                this.press(w.note);
                            }}
                            onMouseUp={() => this.release(w.note)}
                            onMouseLeave={() => this.release(w.note)}
                        >
                            <span className={'tt-piano-key-label'}>{displayKey(w.key, this.state.layout)}</span>
                            <span className={'tt-piano-key-note'}>{noteName(clampNote(w.note + this.state.transpose))}</span>
                        </div>
                        {black && <div
                            className={
                                'tt-piano-black-key' +
                                (this.state.pressedBaseNotes.has(black.note) ? ' active' : '')
                            }
                            onMouseDown={(ev) => {
                                ev.stopPropagation();
                                this.setAltGrHeld(this.isAltGr(ev));
                                this.press(black.note);
                            }}
                            onMouseUp={(ev) => {
                                ev.stopPropagation();
                                this.release(black.note);
                            }}
                            onMouseLeave={() => this.release(black.note)}
                        >
                            <span className={'tt-piano-key-label'}>{displayKey(black.key, this.state.layout)}</span>
                            <span className={'tt-piano-key-note'}>{noteName(clampNote(black.note + this.state.transpose))}</span>
                        </div>}
                    </div>;
                })}
            </div>
        </div>;
    }
}
