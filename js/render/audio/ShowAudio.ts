import {IPC_CONSTANTS_TO_MAIN} from "../../common/IPCConstantsToMain";
import {IPC_CONSTANTS_TO_RENDERER} from "../../common/IPCConstantsToRenderer";
import {getSongParts, partOf} from "../../common/MidiSong";
import {GetSong} from "../../common/ShowPlayer";
import {blockEnd, isAudible, Show, ShowPlayerState} from "../../common/ShowTypes";
import {IPCListenerRef, processIPC} from "../ipc/IPCProvider";
import {InstrumentSynth} from "./InstrumentSynth";

export interface AudioData {
    // Not set if the file is missing or can not be played
    url?: string;
    duration: number;
    // Loudest value of each slice, 0 to 1
    peaks: number[];
}

export const PEAKS_PER_SECOND = 50;
// Further apart and it is set to the right position again
const MAX_DRIFT_SECONDS = 0.15;
const FOLLOW_MS = 50;

const files = new Map<string, AudioData | 'loading'>();
const waiting = new Set<() => void>();
const players = new Map<string, { element: HTMLAudioElement, url: string }>();
let listening = false;
let detached: { timer: number, listener: IPCListenerRef } | undefined;

async function decode(bytes: Uint8Array): Promise<AudioData> {
    // The URL first, decoding takes the buffer away
    const url = URL.createObjectURL(new Blob([bytes.slice()]));
    const context = new OfflineAudioContext(1, 1, 44100);
    const buffer = await context.decodeAudioData(bytes.slice().buffer);
    const samples = buffer.getChannelData(0);
    const slice = buffer.sampleRate / PEAKS_PER_SECOND;
    const peaks: number[] = [];
    for (let from = 0; from < samples.length; from += slice) {
        let peak = 0;
        for (let i = Math.floor(from); i < Math.min(samples.length, from + slice); ++i) {
            peak = Math.max(peak, Math.abs(samples[i]));
        }
        peaks.push(Math.min(1, peak));
    }
    return {duration: buffer.duration, peaks, url};
}

function listen() {
    if (listening) {
        return;
    }
    listening = true;
    processIPC.on(IPC_CONSTANTS_TO_RENDERER.show.audioData, async ({bytes, filename}) => {
        let data: AudioData = {duration: 0, peaks: []};
        try {
            if (bytes) {
                data = await decode(new Uint8Array(bytes));
            }
        } catch (e) {
            console.warn("Failed to read audio file", filename, e);
        }
        files.set(filename, data);
        waiting.forEach((callback) => callback());
    });
}

/** Called whenever a file has been loaded. Returns how to stop that. */
export function onAudioLoaded(callback: () => void): () => void {
    waiting.add(callback);
    return () => waiting.delete(callback);
}

/** Undefined while it is being loaded, which this starts if needed */
export function getAudio(filename: string): AudioData | undefined {
    const known = files.get(filename);
    if (!known) {
        listen();
        files.set(filename, 'loading');
        processIPC.send(IPC_CONSTANTS_TO_MAIN.show.requestAudio, filename);
    }
    return known === 'loading' ? undefined : known;
}

export function stopAudio() {
    stopInstruments();
    players.forEach(({element}) => element.pause());
}

const synth = new InstrumentSynth();
let playedUpTo: number | undefined;
// Further than this between two calls is a jump, not playing
const MAX_STEP_SECONDS = 0.5;

function stopInstruments() {
    playedUpTo = undefined;
    synth.stopAll();
}

// The parts of MIDI files which do not go to the coil
function playInstruments(show: Show, getSong: GetSong, position: number) {
    let from = playedUpTo;
    if (from === undefined || position < from - .05 || position - from > MAX_STEP_SECONDS) {
        synth.stopAll();
        // A few ms are gone already when playing starts, what belongs to the very beginning must still be heard
        from = position - .08;
    }
    playedUpTo = position;
    for (const track of show.tracks) {
        for (const block of isAudible(show, track) ? track.blocks : []) {
            if (block.type !== 'midi' || !(track.speakers || block.mutedParts?.length) || position < block.start ||
                from >= blockEnd(block)) {
                continue;
            }
            const song = getSong(block.filename);
            if (!song) {
                continue;
            }
            const sounds = new Map(getSongParts(song).map((part) => [part.id, part.instrument]));
            const shift = block.start - block.offset;
            for (const note of song.notes) {
                const start = note.start + shift;
                if (start < from || start >= position || start < block.start || start >= blockEnd(block)) {
                    continue;
                }
                const part = partOf(note);
                const sound = block.partSounds?.[part] ?? sounds.get(part);
                if ((track.speakers || block.mutedParts.includes(part)) && sound !== 'off') {
                    const pitch = note.channel === 9 ? note.note : note.note + (block.transpose ?? 0);
                    const seconds = Math.min(note.end + shift, blockEnd(block)) - start;
                    synth.play(sound, pitch, block.volume * note.velocity / 127, seconds);
                }
            }
        }
    }
}

/** Plays what the audio tracks of the show have at this position. Has to be called regularly. */
export function playAudio(show: Show | undefined, position: number, playing: boolean, getSong: GetSong) {
    if (show && playing) {
        playInstruments(show, getSong, position);
    } else if (playedUpTo !== undefined) {
        stopInstruments();
    }
    const active = new Set<string>();
    for (const track of playing && show?.audio || []) {
        for (const clip of track.muted ? [] : track.clips) {
            const url = getAudio(clip.filename)?.url;
            if (!url || position < clip.start || position >= blockEnd(clip)) {
                continue;
            }
            let player = players.get(clip.id);
            if (player?.url !== url) {
                player?.element.pause();
                players.set(clip.id, player = {element: new Audio(url), url});
            }
            const {element} = player;
            const wanted = position - clip.start + clip.offset;
            element.volume = clip.volume;
            if (element.paused || Math.abs(element.currentTime - wanted) > MAX_DRIFT_SECONDS) {
                element.currentTime = wanted;
            }
            if (element.paused) {
                element.play().catch((e) => console.warn("Failed to play audio", clip.filename, e));
            }
            active.add(clip.id);
        }
    }
    players.forEach(({element}, id) => {
        if (!active.has(id)) {
            element.pause();
        }
    });
}

/** The coil goes on playing while the show editor is closed, and so does the audio. */
export function followCoil(show: Show, state: ShowPlayerState, received: number, getSong: GetSong) {
    stopFollowing();
    let current = state;
    let since = received;
    const listener = processIPC.on(IPC_CONSTANTS_TO_RENDERER.show.playerState, (next) => {
        current = next;
        since = performance.now();
        if (next.state === 'stopped') {
            stopFollowing();
            stopAudio();
        }
    });
    const timer = window.setInterval(() => {
        const elapsed = current.state === 'playing' ? (performance.now() - since) / 1000 : 0;
        playAudio(show, current.position + elapsed, current.state === 'playing', getSong);
    }, FOLLOW_MS);
    detached = {listener, timer};
}

export function stopFollowing() {
    if (detached) {
        window.clearInterval(detached.timer);
        processIPC.removeListener(detached.listener);
        detached = undefined;
    }
}
