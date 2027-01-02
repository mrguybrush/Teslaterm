import * as fs from "fs";
import {CoilID} from "../../common/constants";
import {tr} from "../../common/i18n";
import {ToastSeverity} from "../../common/IPCConstantsToRenderer";
import {PlayerActivity} from "../../common/MediaTypes";
import {readMidiOntimeLimits} from "../../common/MidiOntime";
import {MidiSong, parseMidiSong} from "../../common/MidiSong";
import {mergeTracks} from "../../common/ShowMerge";
import {ShowPlayer} from "../../common/ShowPlayer";
import {blockEnd, MidiBlock, Show, ShowPlayerState, ShowStartRequest} from "../../common/ShowTypes";
import {getConnectionState, getOptionalUD3Connection} from "../connection/connection";
import {Connected} from "../connection/state/Connected";
import {requestConfig} from "../connection/telemetry/TelemetryFrame";
import {getUD3State} from "../connection/telemetry/UD3State";
import {UD3Connection} from "../connection/types/UD3Connection";
import {ipcs} from "../ipc/IPCProvider";
import {CoilShowOutput} from "./CoilShowOutput";
import {media_state} from "./media_player";
import {getMidiFilePath} from "./MidiLibrary";

const CONFIG_TIMEOUT_MS = 1500;

interface RunningShow {
    player: ShowPlayer;
    // Replaces what the player gets when the show is changed
    setShow: (show: Show) => void;
    coils: CoilID[];
    outputs: CoilShowOutput[];
}

let running: RunningShow | undefined;
// Starting takes a moment. Goes up with each start and stop, so that a start can tell whether it is still wanted.
let startCount = 0;
let onStateChange: (state: ShowPlayerState) => any = () => undefined;
let listensToMedia = false;
// Files that could not be read are in here as well
const songs = new Map<string, MidiSong | undefined>();

function showToast(message: string, severity: ToastSeverity) {
    ipcs.misc.openGenericToast(tr('Show'), message, severity, 'show');
}

function midiBlocks(show: Show): MidiBlock[] {
    const result: MidiBlock[] = [];
    for (const track of show.tracks) {
        for (const block of track.blocks) {
            if (block.type === 'midi') {
                result.push(block);
            }
        }
    }
    return result;
}

function loadSongs(show: Show) {
    const missing = new Set<string>();
    for (const {filename} of midiBlocks(show)) {
        if (!songs.has(filename)) {
            try {
                songs.set(filename, parseMidiSong(new Uint8Array(fs.readFileSync(getMidiFilePath(filename)))));
            } catch (e) {
                console.warn("Failed to load MIDI file for show", filename, e);
                songs.set(filename, undefined);
                missing.add(filename);
            }
        }
    }
    if (missing.size > 0) {
        showToast(
            tr('These MIDI files are missing and will be skipped: {names}', {names: [...missing].join(', ')}),
            ToastSeverity.warning,
        );
    }
}

type CoilConfig = Array<{name: string, current: string}>;
const configs = new WeakMap<UD3Connection, Promise<CoilConfig>>();

/**
 * Asks the coil for its configuration. While it answers it does not react to other commands, so this should be done
 * ahead of time and not when a show is about to start.
 */
export function fetchCoilConfig(coil: CoilID) {
    const connection = getOptionalUD3Connection(coil);
    const {busActive, transientActive} = getUD3State(coil);
    const busy = running || transientActive || media_state.state === PlayerActivity.playing;
    // With the bus on there could be sparks from MIDI notes, so then it is only done if there is no other way
    if (connection && !busy && !(busActive && configs.has(connection))) {
        configs.set(connection, new Promise((resolve) => requestConfig(coil, resolve)));
    }
}

/** The configuration was probably changed, so it has to be fetched again before it is used. */
export function forgetCoilConfig(coil: CoilID) {
    configs.delete(getOptionalUD3Connection(coil));
}

async function getCoilConfig(coil: CoilID): Promise<CoilConfig> {
    const connection = getOptionalUD3Connection(coil);
    if (!configs.has(connection)) {
        fetchCoilConfig(coil);
    }
    const timeout = new Promise<CoilConfig>((resolve) => setTimeout(() => resolve([]), CONFIG_TIMEOUT_MS));
    return Promise.race([configs.get(connection) ?? [], timeout]);
}

/** Why the show can not run on this coil right now */
function findProblem(coil: CoilID): string | undefined {
    if (!(getConnectionState(coil) instanceof Connected)) {
        return tr('The coil is not connected.');
    } else if (getUD3State(coil).killBitSet) {
        return tr('KILL is set. Reset it to play the show.');
    } else {
        return undefined;
    }
}

const toSong = (filename: string) => songs.get(filename);

/** The numbers of the coils which the tracks of the show ask for, counted from 1 */
function usedCoils(show: Show): number[] {
    return [...new Set(show.tracks.filter((track) => !track.speakers).map((track) => track.coil ?? 1))].sort();
}

/** One track for each of the coils, followed by those which only count for the length of the show */
function mergeForCoils(show: Show, numbers: number[]) {
    const merges = numbers.map((number) => mergeTracks(show, toSong, number));
    const speakers = show.tracks.filter((track) => track.speakers).map((track) => ({...track, solo: false}));
    return {
        dropped: merges.some((merged) => merged.dropped),
        getSong: (filename: string) => merges.map((merged) => merged.getSong(filename))
            .find((song) => song !== undefined),
        show: {...show, tracks: [
            ...merges.map((merged, i) => ({...merged.show.tracks[0], id: 'coil' + numbers[i]})), ...speakers,
        ]},
    };
}

// coils: all that are there, in the order of their numbers
export async function startShow({coils: available, position, show}: ShowStartRequest) {
    stopShow();
    const count = ++startCount;
    const wanted = usedCoils(show);
    const numbers = wanted.filter((number) => available[number - 1] !== undefined);
    const coils = numbers.map((number) => available[number - 1]);
    // Never onto another coil than the one asked for
    if (numbers.length < wanted.length) {
        showToast(
            tr('Tracks for coil {numbers} are left out, it is not connected.', {
                numbers: wanted.filter((number) => !numbers.includes(number)).join(', '),
            }),
            ToastSeverity.warning,
        );
    }
    const problem = coils.map(findProblem).find((p) => p !== undefined);
    if (problem) {
        showToast(problem, ToastSeverity.error);
        sendShowState();
        return;
    }
    if (!listensToMedia) {
        listensToMedia = true;
        media_state.addUpdateCallback((activity) => {
            if (activity === PlayerActivity.playing) {
                stopShow();
            }
        });
    }
    if (media_state.state !== PlayerActivity.idle && media_state.currentFile) {
        media_state.stopPlaying();
    }
    songs.clear();
    loadSongs(show);
    const hasMidi = midiBlocks(show).some((block) => blockEnd(block) > position);
    const limits = await Promise.all(
        coils.map(async (coil) => readMidiOntimeLimits(hasMidi ? await getCoilConfig(coil) : [])),
    );
    if (count !== startCount || coils.some((coil) => findProblem(coil) !== undefined)) {
        sendShowState();
        return;
    }
    if (hasMidi && limits.some(({dutyKnown}) => !dutyKnown)) {
        showToast(
            tr('The coil did not report max_tr_duty. MIDI files play as if it was 10 %.'), ToastSeverity.warning,
        );
    }
    if (coils.some((coil) => !getUD3State(coil).busActive)) {
        showToast(tr('The bus is off, so there will be no sparks.'), ToastSeverity.info);
    }
    const outputs = coils.map((coil, i) => new CoilShowOutput(coil, limits[i].limits));
    let merged = mergeForCoils(show, numbers);
    if (merged.dropped) {
        showToast(
            tr('The coil can not combine normal operation with anything else. The upper track wins.'),
            ToastSeverity.warning,
        );
    }
    const player = new ShowPlayer(merged.show, outputs, (filename) => merged.getSong(filename));
    const setShow = (changed: Show) => {
        merged = mergeForCoils(changed, numbers);
        player.setShow(merged.show);
    };
    running = {coils, outputs, player, setShow};
    player.beforeTick = () => coils.every((coil) => findProblem(coil) === undefined);
    player.onChange = () => {
        if (player.state === 'stopped') {
            outputs.forEach((output) => output.close());
            running = undefined;
        }
        sendShowState();
    };
    player.play(position);
}

/** Only has an effect if the show is running on this coil, or on any coil if none is given. */
export function stopShow(coil?: CoilID) {
    if (coil === undefined || !running || running.coils.includes(coil)) {
        ++startCount;
        running?.player.stop();
    }
}

export function pauseShow() {
    if (running) {
        running.player.pause();
    } else {
        ++startCount;
    }
}

export function resumeShow() {
    if (running?.player.state === 'paused') {
        running.player.play();
    }
}

export function seekShow(position: number) {
    running?.player.seek(position);
}

/** Takes over changes to the show if it is the one running. */
export function updateRunningShow(show: Show) {
    if (running?.player.showID === show.id) {
        loadSongs(show);
        running.setShow(show);
    }
}

export function getShowState(): ShowPlayerState {
    return {
        position: running?.player.position ?? 0,
        showID: running?.player.showID,
        state: running?.player.state ?? 'stopped',
    };
}

export function isShowRunning() {
    return running !== undefined;
}

export function setShowStateListener(listener: (state: ShowPlayerState) => any) {
    onStateChange = listener;
}

export function sendShowState() {
    onStateChange(getShowState());
}
