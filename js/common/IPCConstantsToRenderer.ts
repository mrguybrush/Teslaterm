import {CoilID, coilSuffix, UD3AlarmLevel} from "./constants";
import {FlightSessionInfo, InitialFRState, ParsedEvent} from "./FlightRecorderTypes";
import {MediaFileType, PlayerActivity} from './MediaTypes';
import {MidiEqState} from "./MidiEqualizer";
import {
    MidiLibraryEntry,
    MidiPlayerState,
    MidiPlaylistEntry,
    MidiPreviewFile,
    MidiRecordingResult,
} from "./MidiPlaylistTypes";
import {AllFaders, MixerLayer} from "./MixerTypes";
import {Show, ShowPlayerState} from "./ShowTypes";
import {SingleConnectionOptions} from "./SingleConnectionOptions";
import {TTConfig} from "./TTConfig";
import {SyncedUIConfig} from "./UIConfig";
import {VisualizerEvent} from "./VisualizerTypes";

// The type parameter is purely a compile-time safeguard to make sure both sides agree on what data should be sent over
// this channel
export interface IPCToRendererKey<Type> {
    channel: string;
}

function makeKey<Type>(channel: string): IPCToRendererKey<Type> {
    return {channel};
}

export const IPC_CONSTANTS_TO_RENDERER = {
    centralTab: {
        informTelemetryNames: makeKey<string[]>('present-telemetry-names'),
        setCentralTelemetry: makeKey<[CoilID, CentralTelemetryValue[]]>('central-telemetry'),
        setMixerLayer: makeKey<[MixerLayer, AllFaders]>('set-mixer-layer'),
        setSongList: makeKey<SongListData>('songlist'),
    },
    connect: {
        setSerialSuggestions: makeKey<AvailableSerialPort[]>('suggest-serial'),
        setUDPSuggestions: makeKey<IUDPConnectionSuggestion[]>('suggest-udp'),
    },
    flightRecorder: {
        fullList: makeKey<FRFullListPayload>('fr-event-list'),
        sessionList: makeKey<FlightSessionInfo[]>('flight-session-list'),
        // Webcam recording follows the session, which starts and stops in the main process, but
        // MediaRecorder only exists in the renderer - so the renderer has to be told.
        sessionStarted: makeKey<FlightSessionVideoTarget>('flight-session-started'),
        sessionStopped: makeKey<undefined>('flight-session-stopped'),
        // Reply to requestVideoSavePath; undefined when the save dialog was cancelled.
        videoSavePath: makeKey<string | undefined>('flight-session-video-save-path'),
    },
    menu: {
        setMediaTitle: makeKey<string>('menu-media-title'),
        setScriptName: makeKey<string>('menu-script-name'),
        ud3State: makeKey<[CoilID, UD3State]>('menu-ud3-state'),
    },
    midiPlaylist: {
        library: makeKey<MidiLibraryEntry[]>('midi-playlist-library'),
        playerState: makeKey<MidiPlayerState>('midi-playlist-player-state'),
        playlist: makeKey<MidiPlaylistEntry[]>('midi-playlist-playlist'),
        previewFile: makeKey<MidiPreviewFile>('midi-playlist-preview-file'),
        recordingSaved: makeKey<MidiRecordingResult>('midi-playlist-recording-saved'),
        savedPlaylists: makeKey<string[]>('midi-playlist-saved-list'),
        songEnded: makeKey<undefined>('midi-playlist-song-ended'),
    },
    // Only sent to the window of the visualization
    visualizerEvent: makeKey<VisualizerEvent>('visualizer-event'),
    show: {
        // Already stored, and to be opened
        // Came in without being asked for, the open show stays
        added: makeKey<Show>('show-added'),
        // The bytes are not set if the file is missing
        audioData: makeKey<{ filename: string, bytes?: Uint8Array }>('show-audio-data'),
        audioImported: makeKey<string[]>('show-audio-imported'),
        imported: makeKey<Show>('show-imported'),
        playerState: makeKey<ShowPlayerState>('show-player-state'),
        shows: makeKey<Show[]>('show-list'),
    },
    openToastOn: makeKey<[ToastData, CoilID?]>('open-toast-coil'),
    registerCoil: makeKey<[coil: CoilID, multicoil: boolean]>('register-coil'),
    scope: {
        redrawMedia: makeKey<MediaState>('scope-draw-media'),
    },
    script: {
        requestConfirm: makeKey<ConfirmationRequest>('script-request-confirm'),
    },
    ttConfig: makeKey<TTConfig>('tt-config'),
    udName: makeKey<[CoilID, string]>('ud-name'),
    uiConfig: makeKey<SyncedUIConfig>('uiConfig'),
    updateConnectionState: makeKey<[CoilID, ConnectionStatus]>('update-connection-state'),
    // Dedicated channel rather than the toast system, since it needs to be visible on the connect
    // screen (where the "Check for updates" button lives) and that screen has no toast display.
    // updateAvailable true is what makes the renderer show the separate "Download & install"
    // button - checking and downloading are deliberately two explicit steps. releaseNotes is the
    // GitHub release's auto-generated changelog body, shown before the user commits to downloading.
    updateCheckStatus: makeKey<{
        message: string, isError: boolean, updateAvailable: boolean, releaseNotes?: string,
    }>('update-check-status'),
    // 0-100, sent (throttled to whole-percent changes) while the update zip downloads; undefined
    // is never sent over the wire, the renderer just resets its own local value once the download
    // finishes/fails/gets reset by a new check.
    updateDownloadProgress: makeKey<number>('update-download-progress'),
    // Populated on request (the "Show all versions" button) so the user can pick any past release
    // to install, not just the newest one - the same download/install flow handles both directions.
    availableVersions: makeKey<AvailableVersion[]>('available-versions'),
    // Names of the fake MIDI devices any currently simulated coils offer (see the "Simulate
    // coils" testing feature) - sent as one global, non-per-coil list so every coil's MIDI input
    // dropdown offers all of them and any coil can be freely assigned any of them, exactly like
    // real MIDI devices already work.
    simulatedMidiDevices: makeKey<string[]>('simulated-midi-devices'),
};

/** Where the renderer should write the webcam video for the session that just started. */
export interface FlightSessionVideoTarget {
    videoPath: string;
    videoMetaPath: string;
}

export interface FRFullListPayload {
    events: ParsedEvent[];
    initial: InitialFRState;
    // Only set when the opened session has a webcam recording next to it on disk.
    videoPath?: string;
    videoStartEpochMs?: number;
}

export interface AvailableVersion {
    tag: string;
    name: string;
    publishedAt: string;
}

export function getToRenderIPCPerCoil(coil: CoilID) {
    const suffix = coilSuffix(coil);
    const makeCoilKey = <Type>(channel: string) => makeKey<Type>(channel + suffix);
    return {
        alarmList: makeCoilKey<UD3Alarm[]>('alarms'),
        equalizer: {
            state: makeCoilKey<MidiEqState>('eq-state'),
        },
        firmwarePicked: makeCoilKey<string | undefined>('firmware-picked'),
        // undefined: no upload running. A number in [0, 100]: known progress. -1: running, but no
        // fine-grained progress is available (the FTP-based upload path can't report partial
        // progress - see FibernetFTP.ts).
        firmwareProgress: makeCoilKey<number | undefined>('firmware-progress'),
        meters: {
            configure: makeCoilKey<MeterConfig>('meter-config'),
            setValue: makeCoilKey<SetMeters>('meter-set-value'),
        },
        scope: {
            addValues: makeCoilKey<ScopeValues>('scope-values'),
            configure: makeCoilKey<ScopeTraceConfig>('scope-config'),
            drawLine: makeCoilKey<ScopeLine>('scope-draw-line'),
            drawString: makeCoilKey<ScopeText>('scope-draw-string'),
            startControlled: makeCoilKey<string>('scope-start-controlled'),
        },
        sliders: {
            syncSettings: makeCoilKey<ISliderState>('slider-sync'),
        },
        flightRecorderActive: makeCoilKey<boolean>('fr-active'),
        configList: makeCoilKey<UD3ConfigOption[]>('config-list'),
        singleConfigValue: makeCoilKey<UD3ConfigOption>('single-config-value'),
        terminal: makeCoilKey<string>('terminal'),
        udConfig: makeCoilKey<UD3ConfigOption[]>('ud-config'),
    };
}

export type PerCoilRenderIPCs = ReturnType<typeof getToRenderIPCPerCoil>;

export interface SetMeters {
    readonly values: { [id: number]: number };
}

export interface MeterConfig {
    readonly meterId: number;
    readonly min: number;
    readonly max: number;
    readonly scale: number;
    readonly name: string;
}

export interface CentralTelemetryValue {
    readonly valueName: string;
    readonly min: number;
    readonly max: number;
    readonly value: number;
}

export interface IUD3State {
    readonly busActive: boolean;
    readonly busControllable: boolean;
    readonly transientActive: boolean;
    readonly killBitSet: boolean;
}

export class UD3State implements IUD3State {
    public static DEFAULT_STATE = new UD3State(false, false, false, false);

    public readonly busActive: boolean;
    public readonly busControllable: boolean;
    public readonly transientActive: boolean;
    public readonly killBitSet: boolean;

    constructor(active: boolean, controllable: boolean, transientActive: boolean, killBitSet: boolean) {
        this.busActive = active;
        this.busControllable = controllable;
        this.transientActive = transientActive;
        this.killBitSet = killBitSet;
    }

    public equals(other: UD3State): boolean {
        return this.busActive === other.busActive &&
            this.busControllable === other.busControllable &&
            this.transientActive === other.transientActive &&
            this.killBitSet === other.killBitSet;
    }
}

export interface ScopeTraceConfig {
    readonly id: number;
    readonly min: number;
    readonly max: number;
    readonly offset: number;
    readonly div: number;
    readonly unit: string;
    readonly name: string;
}

export interface ScopeValues {
    readonly values: Array<{ [key: number]: number }>;
}

export interface ScopeLine {
    readonly x1: number;
    readonly y1: number;
    readonly x2: number;
    readonly y2: number;
    readonly traceColorIndex: number;
}

export interface ScopeText {
    readonly x: number;
    readonly y: number;
    readonly traceColorIndex: number;
    readonly size: number;
    readonly str: string;
    readonly center: boolean;
}

export interface MediaState {
    readonly progress: number;
    readonly state: PlayerActivity;
    readonly title: string;
    readonly type: MediaFileType;
}

export interface ConfirmationRequest {
    readonly confirmationID: number;
    readonly message: string;
    readonly title: string | undefined;
}

export interface ISliderState {
    readonly ontimeAbs: number;
    // Tenths of a microsecond, added on top of ontimeAbs. Only firmware that stores pw with a
    // decimal place resolves this; older firmware rounds it away.
    readonly ontimeFine: number;
    readonly ontimeRel: number;
    readonly bps: number;
    readonly burstOntime: number;
    readonly burstOfftime: number;
    readonly onlyMaxOntimeSettable: boolean;
    readonly maxOntime: number;
    readonly maxBPS: number;
    readonly volumeFraction: number;
}

export interface IUDPConnectionSuggestion {
    remoteIP: string;
    desc?: string;
}

export enum ConnectionStatus {
    IDLE,
    CONNECTING,
    CONNECTED,
    RECONNECTING,
    BOOTLOADING,
}

export enum UD3ConfigType {
    TYPE_UNSIGNED,
    TYPE_SIGNED,
    TYPE_FLOAT,
    TYPE_STRING,
}

export interface UD3ConfigOption {
    type: UD3ConfigType;
    name: string;
    help: string;
    min?: number;
    max?: number;
    current: string;
}

export enum ToastSeverity {
    info,
    warning,
    error,
}

export interface ToastData {
    title: string;
    message: string;
    level: ToastSeverity;
    mergeKey?: string;
}

export interface AvailableSerialPort {
    path: string;
    manufacturer: string;
    vendorID: string;
    productID: string;
}

export interface UD3Alarm {
    message: string;
    level: UD3AlarmLevel;
    timestamp: number;
    value?: number;
}

export interface ConnectionPreset {
    name: string;
    options: SingleConnectionOptions;
}

export type ChannelID = number;

export type FaderID = number;

export interface SongListData {
    songs: string[];
    current: number;
}

