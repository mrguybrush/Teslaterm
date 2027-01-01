import {app} from "electron";
import * as fs from "fs";
import {UD3ConnectionType} from "../common/constants";
import {languageForLocale, LANGUAGES, setLanguage} from "../common/i18n";
import {ChannelID, ConnectionPreset} from "../common/IPCConstantsToRenderer";
import {VolumeChannel, VolumeKey, VolumeUpdate} from "../common/MixerTypes";
import {AdvancedOptions, PhysicalMixerType} from "../common/Options";
import {DEFAULT_SCOPE_BACKGROUND, DEFAULT_SCOPE_GRID_LINE, DEFAULT_TRACE_COLORS} from "../common/ScopePalette";
import {FullConnectionOptions, UD3ConnectionOptions} from "../common/SingleConnectionOptions";
import {CoilMixerState, FullUIConfig, SavedMixerState, SyncedUIConfig} from "../common/UIConfig";
import {getOptionalUD3Connection} from "./connection/connection";
import {
    DEFAULT_SERIAL_PRODUCT,
    DEFAULT_SERIAL_VENDOR,
    getDefaultSerialPortForConfig,
} from "./connection/types/SerialCommon";
import {ipcs} from "./ipc/IPCProvider";


let uiConfig: FullUIConfig | undefined;
const FILENAME = 'tt-ui-config.json';

function fixConnectionOptions(options: Partial<FullConnectionOptions>): FullConnectionOptions {
    if (!options) {
        options = {};
    }
    if (options.type === undefined) {
        options.type = UD3ConnectionType.serial_min;
    }
    options.serialOptions = {
        autoProductID: DEFAULT_SERIAL_PRODUCT,
        autoVendorID: DEFAULT_SERIAL_VENDOR,
        autoconnect: false,
        baudrate: 460_800,
        serialPort: getDefaultSerialPortForConfig(),
        ...options.serialOptions,
    };
    options.udpOptions = {
        remoteDesc: 'None',
        remoteIP: "localhost",
        udpMinPort: 1337,
        useDesc: false,
        ...options.udpOptions,
    };
    return options as FullConnectionOptions;
}

function makeDefaultAdvancedOptions(): AdvancedOptions {
    return {
        enableMIDIInput: false,
        midiOptions: {bonjourName: "Teslaterm", localName: "Teslaterm", port: 12001, runMidiServer: false},
        mixerOptions: {type: PhysicalMixerType.none, ip: 'localhost', port: 5004},
        netSidOptions: {enabled: false, port: 6581},
    };
}

function fixConnectionPreset(
    preset: Partial<ConnectionPreset>, fallback: FullConnectionOptions, advanced: AdvancedOptions,
) {
    if (!preset.options.advanced) {
        preset.options.advanced = advanced;
    }
    preset.options.advanced = {...advanced, ...preset.options.advanced};
    preset.options = {
        ...fallback,
        ...preset.options,
        advanced: preset.options.advanced,
    };
}

function fixAdvancedOptions(config: Partial<AdvancedOptions>): AdvancedOptions {
    const defaultConfig = makeDefaultAdvancedOptions();
    const fixed: AdvancedOptions = {...defaultConfig, ...config};
    fixed.mixerOptions = {...defaultConfig.mixerOptions, ...fixed.mixerOptions};
    fixed.midiOptions = {...defaultConfig.midiOptions, ...fixed.midiOptions};
    fixed.netSidOptions = {...defaultConfig.netSidOptions, ...fixed.netSidOptions};
    return fixed;
}

function hasClassicScopeColors(object: Partial<SyncedUIConfig>) {
    return object.scopeBackgroundColor === '#f0f0f0' && object.scopeGridColor === '#bfbfbf';
}

function fixSyncedConfig(object: Partial<SyncedUIConfig>) {
    if (object.connectionPresets === undefined) {
        object.connectionPresets = [];
    }
    if (object.autonomousPresets === undefined) {
        object.autonomousPresets = [];
    }
    object.advancedOptions = fixAdvancedOptions(object.advancedOptions);
    object.lastConnectOptions = fixConnectionOptions(object.lastConnectOptions);
    for (const preset of object.connectionPresets) {
        fixConnectionPreset(preset, object.lastConnectOptions, object.advancedOptions);
    }
    if (object.darkMode === undefined) {
        object.darkMode = true;
    }
    if (!LANGUAGES.some(({id}) => id === object.language)) {
        object.language = languageForLocale(app.getLocale());
    }
    if (object.recordVideo === undefined) {
        object.recordVideo = false;
    }
    if (object.videoDeviceId === undefined) {
        object.videoDeviceId = '';
    }
    if (object.windowWidth === undefined) {
        object.windowWidth = 1800;
    }
    if (object.windowHeight === undefined) {
        object.windowHeight = 1000;
    }
    if (object.sliderSize === undefined) {
        object.sliderSize = 20;
    }
    if (object.voltagePhases === undefined) {
        object.voltagePhases = 1;
    }
    if (hasClassicScopeColors(object)) {
        // A config copied over from classic Teslaterm with its scope colours never touched: those
        // were made for a light grey scope and are unreadable on this version's dark glass.
        object.scopeBackgroundColor = undefined;
        object.scopeGridColor = undefined;
        object.scopeTraceColors = undefined;
    }
    if (object.scopeBackgroundColor === undefined) {
        object.scopeBackgroundColor = DEFAULT_SCOPE_BACKGROUND;
    }
    if (object.scopeGridColor === undefined) {
        object.scopeGridColor = DEFAULT_SCOPE_GRID_LINE;
    }
    if (object.scopeTraceColors === undefined) {
        object.scopeTraceColors = [...DEFAULT_TRACE_COLORS];
    } else if (object.scopeTraceColors.length < DEFAULT_TRACE_COLORS.length) {
        // Topped up rather than only filled in when missing entirely: a config saved before a trace
        // was added keeps its shorter list forever otherwise, and the new trace then falls back to
        // trace 0's colour. Existing entries are left alone so hand-picked colours survive.
        object.scopeTraceColors = [
            ...object.scopeTraceColors,
            ...DEFAULT_TRACE_COLORS.slice(object.scopeTraceColors.length),
        ];
    }
    if (object.scopeLineWidth === undefined) {
        object.scopeLineWidth = 2;
    }
    if (object.centralTelemetry === undefined) {
        object.centralTelemetry = [];
    }
    if (object.midiPrograms === undefined) {
        // Matches VMS.example.mcf
        object.midiPrograms = [
            "default", "Synthkeyboard", "SynthTrump", "piano", "Trumpo", "Seashore", "Synth Drum", "reverse cymbal",
            "Bells", "wannabe Guitar", "Drum Map", "SortOf Organ", "80s Synth",
        ];
    }
    return object as SyncedUIConfig;
}

function getFileData() {
    let object: Partial<FullUIConfig> = (() => {
        try {
            const json = fs.readFileSync(FILENAME, {encoding: 'utf-8'});
            return JSON.parse(json);
        } catch (x) {
            console.warn("Failed to read UI config:", x);
            return {};
        }
    })();
    if (object.syncedConfig === undefined) {
        object = {syncedConfig: fixSyncedConfig(object as Partial<SyncedUIConfig>)};
    } else {
        object.syncedConfig = fixSyncedConfig(object.syncedConfig);
    }
    if (object.mixerStateBySong === undefined) {
        object.mixerStateBySong = {};
    }
    return object as FullUIConfig;
}

let configDirty: boolean = false;

export function saveUIConfigNow() {
    if (configDirty) {
        fs.writeFile(FILENAME, JSON.stringify(getUIConfig(), undefined, 2), () => {});
        configDirty = false;
    }
}

export function getUIConfig() {
    if (!uiConfig) {
        uiConfig = getFileData();
        setLanguage(uiConfig.syncedConfig.language);
        setInterval(saveUIConfigNow, 5000);
    }
    return uiConfig;
}

export function setUIConfig(newConfig: Partial<SyncedUIConfig>) {
    uiConfig.syncedConfig = {...uiConfig.syncedConfig, ...newConfig};
    configDirty = true;
    ipcs.misc.syncUIConfig();
}

export function setLastConnectionOptions(options: UD3ConnectionOptions) {
    const newOptions: FullConnectionOptions = {...getUIConfig().syncedConfig.lastConnectOptions};
    newOptions.type = options.connectionType;
    if (options.connectionType === UD3ConnectionType.udp_min) {
        newOptions.udpOptions = options.options;
    } else if (options.connectionType !== UD3ConnectionType.simulated) {
        newOptions.serialOptions = options.options;
    }
    setUIConfig({lastConnectOptions: newOptions});
}

export function getDefaultVolumes(mediaFile: string): SavedMixerState {
    return getUIConfig().mixerStateBySong[mediaFile] || {
        channelPrograms: [],
        coilSettings: {},
        masterSettings: DEFAULT_COIL_MIXER_STATE,
    };
}

const DEFAULT_COIL_MIXER_STATE: CoilMixerState = {
    channelSettings: [],
    masterSetting: {},
    sidSpecialSettings: {},
};

function updateVolume(
    channel: VolumeChannel | undefined, oldSettings: Partial<CoilMixerState> | undefined, update: VolumeUpdate,
): CoilMixerState {
    if (!oldSettings) {
        oldSettings = {};
    }
    if (channel === undefined) {
        return {
            channelSettings: oldSettings.channelSettings || [],
            masterSetting: {...oldSettings.masterSetting, ...update},
            sidSpecialSettings: oldSettings.sidSpecialSettings,
        };
    } else if (channel === 'sidSpecial') {
        return {
            channelSettings: oldSettings.channelSettings || [],
            masterSetting: {...oldSettings.masterSetting},
            sidSpecialSettings: {...oldSettings.sidSpecialSettings, ...update},
        };
    } else {
        const newChannels = [...(oldSettings.channelSettings || [])];
        const oldSetting = newChannels[channel] || {};
        newChannels[channel] = {...oldSetting, ...update};
        return {
            channelSettings: newChannels,
            masterSetting: oldSettings.masterSetting || {},
            sidSpecialSettings: oldSettings.sidSpecialSettings,
        };
    }
}

export function updateDefaultVolumes(mediaFile: string, key: VolumeKey, update: VolumeUpdate) {
    if (!mediaFile) {
        return;
    }
    const newDefaults: SavedMixerState = {...getDefaultVolumes(mediaFile)};
    if (key.coil === undefined) {
        newDefaults.masterSettings = updateVolume(key.channel, newDefaults.masterSettings, update);
    } else {
        const coilName = getOptionalUD3Connection(key.coil)?.getUDName();
        if (coilName) {
            newDefaults.coilSettings[coilName] = updateVolume(key.channel, newDefaults.coilSettings[coilName], update);
        }
    }
    uiConfig.mixerStateBySong[mediaFile] = newDefaults;
    configDirty = true;
}

export function updateDefaultProgram(mediaFile: string, channel: ChannelID, programID: number) {
    if (!mediaFile) {
        return;
    }
    const programName = getUIConfig().syncedConfig.midiPrograms[programID];
    if (programName !== undefined) {
        const newDefaults: SavedMixerState = {...getDefaultVolumes(mediaFile)};
        newDefaults.channelPrograms = [...newDefaults.channelPrograms];
        newDefaults.channelPrograms[channel] = programName;
        uiConfig.mixerStateBySong[mediaFile] = newDefaults;
        configDirty = true;
    }
}
