import {tr} from "../../common/i18n";
import {IPC_CONSTANTS_TO_MAIN} from "../../common/IPCConstantsToMain";
import {IPC_CONSTANTS_TO_RENDERER, ToastSeverity} from "../../common/IPCConstantsToRenderer";
import {forEachCoil} from "../connection/connection";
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

export class ShowIPC {
    constructor(processIPC: MainIPC) {
        const channels = IPC_CONSTANTS_TO_MAIN.show;
        setShowStateListener((state) => processIPC.send(IPC_CONSTANTS_TO_RENDERER.show.playerState, state));
        processIPC.on(channels.requestShows, () => {
            processIPC.send(IPC_CONSTANTS_TO_RENDERER.show.shows, listShows());
            sendShowState();
            forEachCoil(fetchCoilConfig);
        });
        processIPC.on(channels.save, (show) => this.tryFileAccess(() => saveShow(show)));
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

    private tryFileAccess(access: () => void) {
        try {
            access();
        } catch (e) {
            console.error("While storing show:", e);
            ipcs.misc.openGenericToast(
                tr('Show'),
                tr('The change could not be stored: {error}', {error: String(e.message ?? e)}),
                ToastSeverity.error,
                'show-file',
            );
        }
    }
}
