import {Language} from "./i18n";
import {EqPoint} from "./MidiEqualizer";
import {
    EditedMidi,
    MidiPlaylistEntry,
    MidiRecording,
    MidiSimplifyAlgorithm,
} from "./MidiPlaylistTypes";
import {MixerLayer, VolumeKey, VolumeUpdate} from "./MixerTypes";
import {Show, ShowStartRequest} from "./ShowTypes";
import {MultiConnectionOptions, SingleConnectionOptions} from './SingleConnectionOptions';
import {AutonomousPreset} from "./UIConfig";
import {CoilID, coilSuffix} from "./constants";
import {ConnectionPreset, FaderID} from "./IPCConstantsToRenderer";
import {VisualizerEvent} from "./VisualizerTypes";

// The type parameter is purely a compile-time safeguard to make sure both sides agree on what data should be sent over
// this channel
export interface IPCToMainKey<Type> {
    channel: string;
}

function makeKey<Type>(channel: string): IPCToMainKey<Type> {
    return {channel};
}

export const IPC_CONSTANTS_TO_MAIN = {
    centralTab: {
        requestCentralTelemetrySync: makeKey<undefined>('central-telemetry-sync'),
        requestTelemetryNames: makeKey<undefined>('request-telemetry-names'),
        setCentralTelemetry: makeKey<string[]>('set-central-telemetry'),
        setMIDIProgramOverride: makeKey<[FaderID, number]>('set-program-override'),
        setMixerLayer: makeKey<MixerLayer>('set-mixer-layer'),
        setPlaylistIndex: makeKey<number>('playlist-index'),
        setVolume: makeKey<[VolumeKey, VolumeUpdate]>('set-volume'),
    },
    checkForUpdates: makeKey<undefined>('check-for-updates'),
    downloadUpdate: makeKey<undefined>('download-update'),
    listAvailableVersions: makeKey<undefined>('list-available-versions'),
    selectVersion: makeKey<string>('select-version'),
    startSimulation: makeKey<number>('start-simulation'),
    requestSimulatedMidiDevices: makeKey<undefined>('request-simulated-midi-devices'),
    clearCoils: makeKey<undefined>('clear-coils'),
    commands: {
        setAllKillState: makeKey<boolean>('set-kill-state'),
        setBusState: makeKey<boolean>('set-bus-state'),
        setTRState: makeKey<boolean>('set-tr-state'),
    },
    connect: {
        connect: makeKey<SingleConnectionOptions>('connect-to-ud3'),
        multiconnect: makeKey<MultiConnectionOptions>('connect-to-multiple-ud3'),
        requestSuggestions: makeKey<undefined>('request-connect-suggestions'),
        setPresets: makeKey<ConnectionPreset[]>('set-connect-presets'),
    },
    flightRecorder: {
        // Webcam capture runs in the renderer, so failures there (no camera, permission denied)
        // have to be routed back here to reach the toast system.
        videoError: makeKey<string>('flight-session-video-error'),
        deleteSession: makeKey<string>('flight-session-delete'),
        exportSession: makeKey<string>('flight-session-export'),
        renameSession: makeKey<{filename: string, name: string}>('flight-session-rename'),
        // Native dialogs are main-process-only, but the exported video itself lives in the renderer
        // (WebCodecs encodes it there). So the renderer asks for a destination and writes the file
        // itself, rather than handing the whole export over to be written here - see
        // TelemetryTab.saveExportedVideo for why moving those bytes around is worth avoiding.
        requestVideoSavePath: makeKey<string>('flight-session-video-save-request'),
        openSession: makeKey<string>('flight-session-open'),
        requestSessionList: makeKey<undefined>('flight-session-list-request'),
    },
    loadFile: makeKey<DroppedFile[]>('load-file'),
    loadFlightRecording: makeKey<number[]>('load-flight-recording'),
    midiPlaylist: {
        deleteLibraryFile: makeKey<string>('midi-playlist-delete-file'),
        deleteSavedPlaylist: makeKey<string>('midi-playlist-delete-saved'),
        loadArchiveFile: makeKey<string>('midi-playlist-load-archive-file'),
        loadPlaylistEntry: makeKey<number>('midi-playlist-load-playlist-entry'),
        loadSavedPlaylist: makeKey<string>('midi-playlist-load-saved'),
        pause: makeKey<undefined>('midi-playlist-pause'),
        playArchiveFile: makeKey<string>('midi-playlist-play-archive-file'),
        playPlaylistEntry: makeKey<number>('midi-playlist-play-playlist-entry'),
        requestImport: makeKey<undefined>('midi-playlist-import'),
        requestLibrary: makeKey<undefined>('midi-playlist-library-request'),
        requestPlaylist: makeKey<undefined>('midi-playlist-list-request'),
        requestPreviewFile: makeKey<string>('midi-playlist-request-preview-file'),
        requestSavedPlaylists: makeKey<undefined>('midi-playlist-request-saved'),
        resume: makeKey<undefined>('midi-playlist-resume'),
        saveEdited: makeKey<EditedMidi>('midi-playlist-save-edited'),
        saveRecording: makeKey<MidiRecording>('midi-playlist-save-recording'),
        savePlaylistAs: makeKey<string>('midi-playlist-save-as'),
        seek: makeKey<number>('midi-playlist-seek'),
        setInPoint: makeKey<number>('midi-playlist-set-in-point'),
        setOutPoint: makeKey<number>('midi-playlist-set-out-point'),
        simplifyFile: makeKey<{ filename: string, algorithm: MidiSimplifyAlgorithm }>('midi-playlist-simplify'),
        transposeFile: makeKey<{ filename: string, semitones: number }>('midi-playlist-transpose'),
        stopToStart: makeKey<undefined>('midi-playlist-stop-to-start'),
        setPlaylist: makeKey<MidiPlaylistEntry[]>('midi-playlist-set-playlist'),
    },
    menu: {
        startMedia: makeKey<undefined>('start-media'),
        stopMedia: makeKey<undefined>('stop-media'),
    },
    midiMessage: makeKey<Uint8Array>('midi-message'),
    visualizer: {
        // What is played on this PC instead of the coil
        event: makeKey<VisualizerEvent>('visualizer-event-to-main'),
        open: makeKey<undefined>('visualizer-open'),
        // Whether the window stays in front of all others
        setOnTop: makeKey<boolean>('visualizer-on-top'),
    },
    show: {
        // The show was edited. Only matters if it is playing on a coil; for storing it there is "save".
        changed: makeKey<Show>('show-changed'),
        delete: makeKey<string>('show-delete'),
        // Both ask for the file
        exportFile: makeKey<Show>('show-export-file'),
        importAudio: makeKey<undefined>('show-import-audio'),
        importFile: makeKey<undefined>('show-import-file'),
        requestAudio: makeKey<string>('show-request-audio'),
        fetchOnline: makeKey<undefined>('show-fetch-online'),
        // Its file name, see EXAMPLE_SHOWS
        loadExample: makeKey<string>('show-load-example'),
        pause: makeKey<undefined>('show-pause'),
        requestShows: makeKey<undefined>('show-request-list'),
        resume: makeKey<undefined>('show-resume'),
        save: makeKey<Show>('show-save'),
        seek: makeKey<number>('show-seek'),
        start: makeKey<ShowStartRequest>('show-start'),
        stop: makeKey<undefined>('show-stop'),
    },
    requestFullSync: makeKey<undefined>('request-full-sync'),
    script: {
        confirmOrDeny: makeKey<ConfirmReply>('script-confirm'),
        startScript: makeKey<undefined>('start-script'),
        stopScript: makeKey<undefined>('stop-script'),
    },
    setRecordVideo: makeKey<boolean>('setRecordVideo'),
    setVideoDeviceId: makeKey<string>('setVideoDeviceId'),
    setAutonomousPresets: makeKey<AutonomousPreset[]>('setAutonomousPresets'),
    setDarkMode: makeKey<boolean>('setDarkMode'),
    setLanguage: makeKey<Language>('setLanguage'),
    setMidiInputEnabled: makeKey<boolean>('setMidiInputEnabled'),
    setScopeBackgroundColor: makeKey<string>('setScopeBackgroundColor'),
    setScopeGridColor: makeKey<string>('setScopeGridColor'),
    setScopeLineWidth: makeKey<number>('setScopeLineWidth'),
    setScopeTraceColors: makeKey<string[]>('setScopeTraceColors'),
    setSliderSize: makeKey<number>('setSliderSize'),
    setVoltagePhases: makeKey<number>('setVoltagePhases'),
    setWindowSizeToCurrent: makeKey<undefined>('setWindowSizeToCurrent'),
    sliders: {
        setBPS: makeKey<number>('slider-set-bps'),
        setBurstOfftime: makeKey<number>('slider-set-burst-offtime'),
        setBurstOntime: makeKey<number>('slider-set-burst-ontime'),
        setOntimeRelative: makeKey<number>('slider-set-ontime-rel'),
    },
};

export function getToMainIPCPerCoil(coil: CoilID) {
    const suffix = coilSuffix(coil);
    const makeCoilKey = <Type>(channel: string) => makeKey<Type>(channel + suffix);
    return {
        commands: {
            confirmFirmwareUpload: makeCoilKey<undefined>('confirm-firmware-upload'),
            pickFirmwareFile: makeCoilKey<undefined>('pick-firmware-file'),
            saveEEPROM: makeCoilKey<undefined>('save-eeprom'),
            setBusState: makeCoilKey<boolean>('set-bus-state'),
            setKillState: makeCoilKey<boolean>('set-kill-state'),
            setParms: makeCoilKey<Map<string, string>>('set-parms'),
            setTRState: makeCoilKey<boolean>('set-tr-state'),
        },
        dumpFlightRecorder: makeCoilKey<CoilID>('dump-flight-recorder'),
        equalizer: {
            requestState: makeCoilKey<undefined>('eq-request-state'),
            setEnabled: makeCoilKey<boolean>('eq-set-enabled'),
            setPoints: makeCoilKey<EqPoint[]>('eq-set-points'),
        },
        flightRecorder: {
            requestState: makeCoilKey<undefined>('fr-request-state'),
            // The name the user typed into the Flight Session tab before hitting Record, if any.
            startRecording: makeCoilKey<string | undefined>('fr-start-recording'),
            stopRecording: makeCoilKey<undefined>('fr-stop-recording'),
        },
        manualCommand: makeCoilKey<string>('manual-command'),
        midiMessage: makeCoilKey<Uint8Array>('midi-message'),
        menu: {
            disconnect: makeCoilKey<undefined>('disconnect-from-coil'),
            downloadUD3ConfigElectron: makeCoilKey<undefined>('download-ud-config-electron'),
            requestAlarmList: makeCoilKey<undefined>('request-alarms'),
            reconnect: makeCoilKey<undefined>('reconnect-if-idle'),
            requestConfigList: makeCoilKey<undefined>('request-config-list'),
            requestSingleConfig: makeCoilKey<string>('request-single-config'),
            requestUDConfig: makeCoilKey<undefined>('request-ud-config'),
        },
        sliders: {
            setBPS: makeCoilKey<number>('slider-set-bps'),
            setBurstOfftime: makeCoilKey<number>('slider-set-burst-offtime'),
            setBurstOntime: makeCoilKey<number>('slider-set-burst-ontime'),
            setOntimeAbsolute: makeCoilKey<number>('slider-set-ontime-abs'),
            setOntimeFine: makeCoilKey<number>('slider-set-ontime-fine'),
            setVolumeFraction: makeKey<number>('slider-volume-fraction'),
        },
    };
}

export type PerCoilMainIPCs = ReturnType<typeof getToMainIPCPerCoil>;

export class ConfirmReply {
    public readonly confirmed: boolean;
    public readonly requestID: number;

    constructor(confirmed: boolean, id: number) {
        this.confirmed = confirmed;
        this.requestID = id;
    }
}

export interface DroppedFile {
    name: string;
    bytes: number[];
    path?: string;
}
