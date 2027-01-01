import {dialog} from "electron";
import * as fs from "fs";
import * as path from "path";
import {tr} from "../../common/i18n";
import {IPC_CONSTANTS_TO_MAIN} from "../../common/IPCConstantsToMain";
import {IPC_CONSTANTS_TO_RENDERER, ToastSeverity} from "../../common/IPCConstantsToRenderer";
import {Show} from "../../common/ShowTypes";
import {forEachCoil} from "../connection/connection";
import {mainWindow} from "../main_electron";
import {AUDIO_EXTENSIONS, readAudio, saveAudio} from "../media/AudioLibrary";
import {importShowFile, SHOW_FILE_EXTENSION, writeShowFile} from "../media/ShowFile";
import {deleteShow, listShows, saveShow} from "../media/ShowLibrary";
import {
    fetchCoilConfig,
    isShowRunning,
    pauseShow,
    resumeShow,
    seekShow,
    sendShowState,
    setShowStateListener,
    startShow,
    stopShow,
    updateRunningShow,
} from "../media/ShowPlayback";
import {ipcs, MainIPC} from "./IPCProvider";
import {EXAMPLE_SHOWS} from "../../common/ExampleShows";
import {fetchOnlineShows} from "../media/OnlineShowSource";

export class ShowIPC {
    private readonly processIPC: MainIPC;
    private lookedOnline = false;

    constructor(processIPC: MainIPC) {
        this.processIPC = processIPC;
        const channels = IPC_CONSTANTS_TO_MAIN.show;
        setShowStateListener((state) => processIPC.send(IPC_CONSTANTS_TO_RENDERER.show.playerState, state));
        processIPC.on(channels.requestShows, () => {
            processIPC.send(IPC_CONSTANTS_TO_RENDERER.show.shows, listShows());
            sendShowState();
            forEachCoil(fetchCoilConfig);
            // Like an update, once per start as soon as shows are looked at
            if (!this.lookedOnline) {
                this.lookedOnline = true;
                this.fetchOnline(false);
            }
        });
        processIPC.on(channels.save, (show) => this.tryFileAccess(() => saveShow(show)));
        processIPC.onAsync(channels.exportFile, (show) => this.exportFile(show));
        processIPC.onAsync(channels.importFile, () => this.importFile());
        processIPC.on(channels.loadExample, (file) => {
            // Only what is known, it becomes part of a path
            if (EXAMPLE_SHOWS.some((example) => example.file === file)) {
                this.importText(
                    fs.readFileSync(path.join(__dirname, `../../../examples/${file}.flux`), "utf-8"),
                );
            }
        });
        processIPC.onAsync(channels.fetchOnline, () => this.fetchOnline(true));
        processIPC.onAsync(channels.importAudio, () => this.importAudio());
        processIPC.on(channels.requestAudio, (filename) => {
            let bytes: Buffer | undefined;
            try {
                bytes = readAudio(filename);
            } catch (e) {
                console.warn("Failed to read audio file", filename, e);
            }
            processIPC.send(IPC_CONSTANTS_TO_RENDERER.show.audioData, {bytes, filename});
        });
        processIPC.on(channels.delete, (id) => this.tryFileAccess(() => deleteShow(id)));
        processIPC.on(channels.changed, (show) => updateRunningShow(show));
        processIPC.onAsync(channels.start, (request) => startShow(request));
        processIPC.on(channels.pause, () => pauseShow());
        processIPC.on(channels.resume, () => resumeShow());
        processIPC.on(channels.stop, () => stopShow());
        processIPC.on(channels.seek, (position) => seekShow(position));
    }

    public tick100() {
        if (isShowRunning()) {
            sendShowState();
        }
    }

    /** Takes the content of a .flux file. */
    public importText(text: string) {
        try {
            const show = importShowFile(text);
            ipcs.midiPlaylist.sendLibrary();
            this.processIPC.send(IPC_CONSTANTS_TO_RENDERER.show.imported, show);
            this.showToast(tr('"{name}" is now in your shows.', {name: show.name}), ToastSeverity.info);
        } catch (e) {
            console.error("While importing show:", e);
            this.showToast(tr('This file could not be read as a show.'), ToastSeverity.error);
        }
    }

    // Only when asked for does it say that there is nothing new, or that it did not work
    private async fetchOnline(asked: boolean) {
        try {
            const count = await fetchOnlineShows((show) => {
                ipcs.midiPlaylist.sendLibrary();
                this.processIPC.send(IPC_CONSTANTS_TO_RENDERER.show.added, show);
                this.showToast(tr('New show: "{name}"', {name: show.name}), ToastSeverity.info);
            });
            if (asked && count === 0) {
                this.showToast(tr('There are no new shows.'), ToastSeverity.info);
            }
        } catch (e) {
            console.warn("While looking for new shows:", e);
            if (asked) {
                this.showToast(
                    tr('Looking for new shows failed: {error}', {error: String(e.message ?? e)}), ToastSeverity.error,
                );
            }
        }
    }

    private async importAudio() {
        const result = await dialog.showOpenDialog(mainWindow, {
            filters: [{extensions: AUDIO_EXTENSIONS, name: 'Audio'}],
            properties: ["openFile", "multiSelections"],
        });
        const names: string[] = [];
        for (const filePath of result.canceled ? [] : result.filePaths) {
            this.tryFileAccess(() => names.push(saveAudio(path.basename(filePath), fs.readFileSync(filePath))));
        }
        if (names.length > 0) {
            this.processIPC.send(IPC_CONSTANTS_TO_RENDERER.show.audioImported, names);
        }
    }

    private async importFile() {
        const result = await dialog.showOpenDialog(mainWindow, {
            filters: [{extensions: [SHOW_FILE_EXTENSION], name: tr('Shows')}],
            properties: ["openFile", "multiSelections"],
        });
        for (const filePath of result.canceled ? [] : result.filePaths) {
            this.importText(await fs.promises.readFile(filePath, "utf-8"));
        }
    }

    private async exportFile(show: Show) {
        const result = await dialog.showSaveDialog(mainWindow, {
            defaultPath: `${show.name.replace(/[<>:"/\\|?*\x00-\x1f]/g, "_")}.${SHOW_FILE_EXTENSION}`,
            filters: [{extensions: [SHOW_FILE_EXTENSION], name: tr('Shows')}],
        });
        if (result.canceled || !result.filePath) {
            return;
        }
        this.tryFileAccess(() => {
            const missing = writeShowFile(result.filePath, show);
            if (missing.length > 0) {
                this.showToast(
                    tr('Exported without these MIDI files, they are missing: {names}', {names: missing.join(', ')}),
                    ToastSeverity.warning,
                );
            } else {
                this.showToast(
                    tr('Exported as {file}', {file: path.basename(result.filePath)}), ToastSeverity.info,
                );
            }
        });
    }

    private showToast(message: string, severity: ToastSeverity) {
        ipcs.misc.openGenericToast(tr('Show'), message, severity, 'show-file');
    }

    private tryFileAccess(access: () => void) {
        try {
            access();
        } catch (e) {
            console.error("While storing show:", e);
            this.showToast(
                tr('The change could not be stored: {error}', {error: String(e.message ?? e)}), ToastSeverity.error,
            );
        }
    }
}
