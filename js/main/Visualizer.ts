import {app, BrowserWindow, Rectangle, screen} from "electron";
import * as fs from "fs";
import * as path from "path";
import {CoilID} from "../common/constants";
import {tr} from "../common/i18n";
import {IPC_CONSTANTS_TO_RENDERER} from "../common/IPCConstantsToRenderer";
import {VisualizerEvent, VisualizerPulses} from "../common/VisualizerTypes";
import {getConnectedCoils} from "./connection/connection";
import {getUD3State} from "./connection/telemetry/UD3State";
import {ipcs} from "./ipc/IPCProvider";
import {getUIConfig} from "./UIConfigHandler";

const MIDI_SOURCE = 'coil';
const SID_SOURCE = 'sid';
const PULSES_KEY = 'coil-pulses';
const NUM_SID_VOICES = 3;
const SID_REGISTERS_PER_VOICE = 7;
const SID_HZ_PER_STEP = 985248 / (1 << 24);

let visualizer: BrowserWindow | undefined;
// Only changes are sent
let lastPulses = '';
const sidNotes: Array<number | undefined> = [];

// Where the window was, so that it is there again, for example on a projector
interface WindowPlace {
    bounds: Rectangle;
    fullscreen: boolean;
}

function placeFile() {
    return path.join(app.getPath('userData'), 'visualizer-window.json');
}

// Undefined if the screen it was on is not there any more
function loadPlace(): WindowPlace | undefined {
    try {
        const place: WindowPlace = JSON.parse(fs.readFileSync(placeFile(), {encoding: 'utf-8'}));
        const {height, width, x, y} = place.bounds;
        const visible = screen.getAllDisplays().some(({workArea: area}) =>
            x < area.x + area.width && x + width > area.x && y >= area.y - 20 && y < area.y + area.height);
        return visible ? place : undefined;
    } catch (e) {
        return undefined;
    }
}

function savePlace(place: WindowPlace) {
    try {
        fs.writeFileSync(placeFile(), JSON.stringify(place));
    } catch (e) {
        console.warn('Saving the place of the visualization:', e);
    }
}

/** The window with the coil whose sparks follow the music, or brings it to the front if it is already open. */
export function openVisualizer(mainWindow: BrowserWindow) {
    if (visualizer) {
        visualizer.show();
        visualizer.focus();
        return;
    }
    const place = loadPlace();
    const newWindow = new BrowserWindow({
        autoHideMenuBar: true,
        backgroundColor: '#0b0f0e',
        height: 720,
        icon: path.join(__dirname, process.platform === "win32" ? "../../app-icon.ico" : "../../app-icon.png"),
        minHeight: 240,
        minWidth: 240,
        title: `TeslaTerm Flux – ${tr('Visualization')}`,
        webPreferences: {contextIsolation: false, nodeIntegration: true},
        width: 900,
        ...place?.bounds,
    });
    let fullscreen = false;
    newWindow.on("enter-html-full-screen", () => fullscreen = true);
    newWindow.on("leave-html-full-screen", () => fullscreen = false);
    newWindow.on("close", () => savePlace({bounds: newWindow.getNormalBounds(), fullscreen}));
    if (place?.fullscreen) {
        // Asked for by the page itself, so that it knows about it and can leave it again
        newWindow.webContents.once("did-finish-load", () => {
            newWindow.webContents.executeJavaScript('document.documentElement.requestFullscreen()', true)
                .catch((err) => console.warn('Changing to full screen:', err));
        });
    }
    visualizer = newWindow;
    newWindow.setMenuBarVisibility(false);
    newWindow.on("page-title-updated", (event) => event.preventDefault());
    newWindow.webContents.on("did-finish-load", () => lastPulses = '');
    // The visualization may cover the main window completely. What is played there has to stay in time.
    mainWindow.webContents.setBackgroundThrottling(false);
    const onMainClosed = () => newWindow.close();
    mainWindow.once("closed", onMainClosed);
    newWindow.on("closed", () => {
        visualizer = undefined;
        if (!mainWindow.isDestroyed()) {
            mainWindow.off("closed", onMainClosed);
            mainWindow.webContents.setBackgroundThrottling(true);
        }
    });
    newWindow.loadFile(
        path.join(__dirname, "../../visualizer.html"), {query: {lang: getUIConfig().syncedConfig.language}},
    ).catch((err) => console.error("Opening the visualization:", err));
}

export function setVisualizerOnTop(onTop: boolean) {
    visualizer?.setAlwaysOnTop(onTop);
}

export function sendToVisualizer(event: VisualizerEvent) {
    visualizer?.webContents.send(IPC_CONSTANTS_TO_RENDERER.visualizerEvent.channel, event);
}

/** Has to be called with everything that is sent to a coil. */
export function visualizeMidi(coil: CoilID, data: ArrayLike<number>) {
    if (!visualizer) {
        return;
    }
    const kind = data[0] >> 4;
    const key = `${MIDI_SOURCE}-${data[0] & 0xf}-${data[1]}`;
    if (kind === 0x9 && data[2] > 0) {
        if (!getUD3State(coil).killBitSet) {
            sendToVisualizer({key, level: data[2] / 127 * getCoilLevel(coil), note: data[1], type: 'noteOn'});
        }
    } else if (kind === 0x8 || kind === 0x9) {
        sendToVisualizer({key, type: 'noteOff'});
    } else if (kind === 0xb && (data[1] === 0x78 || data[1] === 0x7b)) {
        sendToVisualizer({source: MIDI_SOURCE, type: 'silence'});
    }
}

/** The registers of the SID that are playing now, or undefined if no SID file is playing any more. */
export function visualizeSID(registers: ArrayLike<number> | undefined) {
    if (!visualizer) {
        return;
    }
    for (let voice = 0; voice < NUM_SID_VOICES; ++voice) {
        const offset = voice * SID_REGISTERS_PER_VOICE;
        const step = registers ? registers[offset] + 256 * registers[offset + 1] : 0;
        const gate = registers !== undefined && (registers[offset + 4] & 1) !== 0 && step > 0;
        const note = gate ? Math.round(69 + 12 * Math.log2(step * SID_HZ_PER_STEP / 440)) : undefined;
        if (note !== sidNotes[voice]) {
            sidNotes[voice] = note;
            const key = `${SID_SOURCE}-${voice}`;
            sendToVisualizer(
                note === undefined ? {key, type: 'noteOff'} : {key, level: .7, note, type: 'noteOn'},
            );
        }
    }
}

export function tickVisualizer() {
    if (!visualizer) {
        return;
    }
    const coils = getConnectedCoils().filter((coil) => !getUD3State(coil).killBitSet);
    const running = coils.find((coil) => getUD3State(coil).transientActive && ipcs.sliders(coil)?.ontime > 0);
    let pulses: VisualizerPulses | undefined;
    if (running !== undefined) {
        const {bps, burstOfftime, burstOntime} = ipcs.sliders(running).getSettings();
        pulses = {bps, burstOff: burstOfftime, burstOn: burstOntime, level: getCoilLevel(running)};
    }
    // Of the strongest coil, if there are several
    const strongest = coils.map((coil) => ipcs.sliders(coil)).filter((sliders) => sliders !== undefined)
        .sort((a, b) => b.ontime - a.ontime)[0];
    let settings: Extract<VisualizerEvent, { type: 'settings' }>['settings'];
    if (strongest) {
        const {bps, burstOfftime, burstOntime, volumeFraction} = strongest.getSettings();
        settings = {
            bps, burstOff: burstOfftime, burstOn: burstOntime, ontime: strongest.ontime, volume: volumeFraction,
        };
    }
    const description = JSON.stringify([coils.length > 0, pulses, settings]);
    if (description !== lastPulses) {
        lastPulses = description;
        if (coils.length === 0) {
            // KILL is set or the connection was closed, so there will be no end of the sounding notes
            sendToVisualizer({source: MIDI_SOURCE, type: 'silence'});
        }
        sendToVisualizer({settings, type: 'settings'});
        sendToVisualizer({key: PULSES_KEY, pulses, type: 'pulses'});
    }
}

// Twice the ontime makes longer sparks, but by far not twice as long
function getCoilLevel(coil: CoilID): number {
    const sliders = ipcs.sliders(coil);
    return sliders ? sliders.getSettings().volumeFraction * Math.sqrt(sliders.ontime / sliders.maxOntime) : 1;
}
