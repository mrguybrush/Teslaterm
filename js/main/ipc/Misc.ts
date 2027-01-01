import {CoilID} from "../../common/constants";
import {setLanguage, tr} from "../../common/i18n";
import {getToMainIPCPerCoil, IPC_CONSTANTS_TO_MAIN} from "../../common/IPCConstantsToMain";
import {
    ConnectionStatus, getToRenderIPCPerCoil,
    IPC_CONSTANTS_TO_RENDERER, PerCoilRenderIPCs, ToastData,
    ToastSeverity,
    UD3ConfigOption,
} from "../../common/IPCConstantsToRenderer";
import {forEachCoil, getMixer, startSimulation} from "../connection/connection";
import {getFlightRecorder} from "../connection/flightrecorder/FlightRecorder";
import {resendSimulatedMidiDevices} from "../connection/types/SimulatedConnection";
import {config} from "../init";
import {mainWindow} from "../main_electron";
import {media_state} from "../media/media_player";
import {sendEqState, setEqEnabled, setEqPoints} from "../midi/CoilEqualizer";
import {playMidiData, playMidiDataOn} from "../midi/midi";
import {getUIConfig, setUIConfig} from "../UIConfigHandler";
import {checkForUpdates, downloadAndInstallUpdate, listAvailableVersions, selectVersion} from "../UpdateChecker";
import {openVisualizer, sendToVisualizer, setVisualizerOnTop} from "../Visualizer";
import {ipcs, MainIPC} from "./IPCProvider";
import {TemporaryIPC} from "./TemporaryIPC";

export function sendCoilSync(coil: CoilID) {
    ipcs.coilMenu(coil).sendFullState();
    ipcs.coilMisc(coil).sendSync();
    ipcs.scope(coil).sendConfig();
    ipcs.meters(coil).sendConfig();
    ipcs.sliders(coil).sendSliderSync();
}

export class ByCoilMiscIPC {
    private readonly processIPC: TemporaryIPC;
    private readonly coil: CoilID;
    private lastConnectionState: ConnectionStatus = ConnectionStatus.IDLE;
    private renderIPCs: PerCoilRenderIPCs;
    private udName: string;

    constructor(processIPC: TemporaryIPC, coil: CoilID) {
        this.coil = coil;
        this.processIPC = processIPC;
        this.renderIPCs = getToRenderIPCPerCoil(this.coil);
        processIPC.on(
            getToMainIPCPerCoil(coil).dumpFlightRecorder,
            (coil) => getFlightRecorder(coil).exportAsFile(),
        );
        processIPC.onAsync(
            getToMainIPCPerCoil(coil).midiMessage,
            (msg) => playMidiDataOn(coil, msg),
        );
        processIPC.on(
            getToMainIPCPerCoil(coil).equalizer.requestState,
            () => sendEqState(coil),
        );
        processIPC.on(
            getToMainIPCPerCoil(coil).equalizer.setEnabled,
            (enabled) => setEqEnabled(coil, enabled),
        );
        processIPC.on(
            getToMainIPCPerCoil(coil).equalizer.setPoints,
            (points) => setEqPoints(coil, points),
        );
    }

    public setConnectionState(newState: ConnectionStatus) {
        this.lastConnectionState = newState;
        this.processIPC.send(IPC_CONSTANTS_TO_RENDERER.updateConnectionState, [this.coil, newState]);
    }

    public openUDConfig(configToSync: UD3ConfigOption[]) {
        this.processIPC.send(this.renderIPCs.udConfig, configToSync);
    }

    public openToast(title: string, message: string, level: ToastSeverity, mergeKey?: string) {
        const msg: ToastData = {level, title, message, mergeKey};
        this.processIPC.send(IPC_CONSTANTS_TO_RENDERER.openToastOn, [msg, this.coil]);
    }

    public sendUDName(name: string) {
        this.udName = name;
        this.sendSync();
    }

    public sendSync() {
        if (this.udName) {
            this.processIPC.send(IPC_CONSTANTS_TO_RENDERER.udName, [this.coil, this.udName]);
        }
        this.processIPC.send(
            IPC_CONSTANTS_TO_RENDERER.updateConnectionState, [this.coil, this.lastConnectionState],
        );
    }

    public init() {
    }
}
export class CommonMiscIPC {
    private readonly processIPC: MainIPC;

    constructor(processIPC: MainIPC) {
        this.processIPC = processIPC;
        this.processIPC.on(IPC_CONSTANTS_TO_MAIN.requestFullSync, async () => {
            ipcs.menu.sendFullState();
            this.syncUIConfig();
            this.processIPC.send(IPC_CONSTANTS_TO_RENDERER.ttConfig, config);
        });
        this.processIPC.on(IPC_CONSTANTS_TO_MAIN.midiMessage, (msg) => {
            playMidiData(msg);
        });
        // Leaves the scope colours alone: its glass stays dark in both themes.
        this.processIPC.on(IPC_CONSTANTS_TO_MAIN.setDarkMode, (darkMode) => {
            setUIConfig({darkMode});
        });
        this.processIPC.on(IPC_CONSTANTS_TO_MAIN.visualizer.open, () => openVisualizer(mainWindow));
        this.processIPC.on(IPC_CONSTANTS_TO_MAIN.visualizer.event, sendToVisualizer);
        this.processIPC.on(IPC_CONSTANTS_TO_MAIN.visualizer.setOnTop, setVisualizerOnTop);
        this.processIPC.on(IPC_CONSTANTS_TO_MAIN.setLanguage, (language) => {
            setLanguage(language);
            setUIConfig({language});
        });
        this.processIPC.on(IPC_CONSTANTS_TO_MAIN.setMidiInputEnabled, (enableMIDIInput) => {
            setUIConfig({advancedOptions: {...getUIConfig().syncedConfig.advancedOptions, enableMIDIInput}});
        });
        this.processIPC.on(IPC_CONSTANTS_TO_MAIN.setRecordVideo, (recordVideo) => {
            setUIConfig({recordVideo});
        });
        this.processIPC.on(IPC_CONSTANTS_TO_MAIN.setVideoDeviceId, (videoDeviceId) => {
            setUIConfig({videoDeviceId});
        });
        this.processIPC.on(IPC_CONSTANTS_TO_MAIN.flightRecorder.videoError, (message) => {
            ipcs.misc.openGenericToast(tr('Video recording'), message, ToastSeverity.error, 'fr-video');
        });
        this.processIPC.on(IPC_CONSTANTS_TO_MAIN.setAutonomousPresets, (autonomousPresets) => {
            setUIConfig({autonomousPresets});
        });
        this.processIPC.on(IPC_CONSTANTS_TO_MAIN.checkForUpdates, () => {
            checkForUpdates();
        });
        this.processIPC.on(IPC_CONSTANTS_TO_MAIN.downloadUpdate, () => {
            downloadAndInstallUpdate();
        });
        this.processIPC.on(IPC_CONSTANTS_TO_MAIN.listAvailableVersions, () => {
            listAvailableVersions();
        });
        this.processIPC.on(IPC_CONSTANTS_TO_MAIN.selectVersion, (tag) => {
            selectVersion(tag);
        });
        this.processIPC.on(IPC_CONSTANTS_TO_MAIN.startSimulation, (count) => {
            startSimulation(count).catch((err) => console.error("While starting simulation:", err));
        });
        this.processIPC.on(IPC_CONSTANTS_TO_MAIN.requestSimulatedMidiDevices, () => {
            resendSimulatedMidiDevices();
        });
        this.processIPC.on(IPC_CONSTANTS_TO_MAIN.setSliderSize, (sliderSize) => {
            setUIConfig({sliderSize});
        });
        this.processIPC.on(IPC_CONSTANTS_TO_MAIN.setVoltagePhases, (voltagePhases) => {
            setUIConfig({voltagePhases});
        });
        this.processIPC.on(IPC_CONSTANTS_TO_MAIN.setScopeBackgroundColor, (scopeBackgroundColor) => {
            setUIConfig({scopeBackgroundColor});
        });
        this.processIPC.on(IPC_CONSTANTS_TO_MAIN.setScopeGridColor, (scopeGridColor) => {
            setUIConfig({scopeGridColor});
        });
        this.processIPC.on(IPC_CONSTANTS_TO_MAIN.setScopeTraceColors, (scopeTraceColors) => {
            setUIConfig({scopeTraceColors});
        });
        this.processIPC.on(IPC_CONSTANTS_TO_MAIN.setScopeLineWidth, (scopeLineWidth) => {
            setUIConfig({scopeLineWidth});
        });
        this.processIPC.on(IPC_CONSTANTS_TO_MAIN.setWindowSizeToCurrent, () => {
            const bounds = mainWindow?.getBounds();
            if (bounds) {
                setUIConfig({windowHeight: bounds.height, windowWidth: bounds.width});
            }
        });
        this.processIPC.on(
            IPC_CONSTANTS_TO_MAIN.centralTab.setCentralTelemetry,
            (newTelemetryNames) => setUIConfig({centralTelemetry: newTelemetryNames}),
        );
        this.processIPC.on(
            IPC_CONSTANTS_TO_MAIN.centralTab.requestCentralTelemetrySync,
            () => forEachCoil((coil) => ipcs.meters(coil).sendCentralTelemetry()),
        );
        this.processIPC.on(IPC_CONSTANTS_TO_MAIN.requestFullSync, () => {
            forEachCoil(sendCoilSync);
            getMixer()?.sendFullState();
        });
    }

    public openGenericToast(title: string, message: any, severity: ToastSeverity, mergeKey?: string) {
        this.processIPC.send(
            IPC_CONSTANTS_TO_RENDERER.openToastOn, [{title, message, level: severity, mergeKey}, undefined],
        );
    }

    public sendSimulatedMidiDevices(names: string[]) {
        this.processIPC.send(IPC_CONSTANTS_TO_RENDERER.simulatedMidiDevices, names);
    }

    public syncUIConfig() {
        this.processIPC.send(IPC_CONSTANTS_TO_RENDERER.uiConfig, getUIConfig().syncedConfig);
    }

    public updateMediaInfo() {
        this.processIPC.send(IPC_CONSTANTS_TO_RENDERER.scope.redrawMedia,
            {
                progress: media_state.progress,
                state: media_state.state,
                title: media_state.title,
                type: media_state.type,
            });
    }

    public init() {
    }
}
