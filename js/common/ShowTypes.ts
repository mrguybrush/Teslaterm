import {CoilID} from "./constants";
import {InstrumentName, INSTRUMENTS} from "./MidiSong";

/** The values of a block that can change over its time. */
export type CurveParameter = 'ontime' | 'bps' | 'volume' | 'burstOn' | 'burstOff';

export interface CurvePoint {
    // In seconds from the start of the block. Can be outside of it if the block was shortened.
    time: number;
    value: number;
}

/** Sorted by time and never empty. In between the value goes straight from one point to the next. */
export type ShowCurves = Partial<Record<CurveParameter, CurvePoint[]>>;

interface ShowBlockBase {
    id: string;
    // Both in seconds
    start: number;
    duration: number;
    // In µs. Blocks with MIDI files treat it as the limit that no note exceeds.
    ontime: number;
    // 0 to 1
    volume: number;
    // A value with a curve follows it instead of being constant
    curves?: ShowCurves;
}

/** Normal operation: the interrupter runs with fixed values, as with the sliders and "TR start". */
export interface NormalBlock extends ShowBlockBase {
    type: 'normal';
    bps: number;
    // In ms. There are only bursts if both are above 0.
    burstOn: number;
    burstOff: number;
}

export interface MidiBlock extends ShowBlockBase {
    type: 'midi';
    // Name in the MIDI archive
    filename: string;
    // Where in the file the block starts, in seconds
    offset: number;
    fileDuration: number;
    // In semitones
    transpose?: number;
    // Parts of the file which are not played, see getSongParts
    mutedParts?: string[];
    // What those sound like on the speakers, if not as the file asks for
    partSounds?: Record<string, InstrumentName | 'off'>;
}

export type ShowBlock = NormalBlock | MidiBlock;

/**
 * Everything one coil does. A coil can either run normally or play MIDI, so the blocks of a track never overlap.
 * They are sorted by their start.
 */
export interface ShowTrack {
    id: string;
    blocks: ShowBlock[];
    // Factor for the ontime of all blocks, 1 leaves them as they are
    power: number;
    muted?: boolean;
    solo?: boolean;
    // The whole track is played by the speakers with instrument sounds, never by the coil
    speakers?: boolean;
    // Otherwise the number of the coil playing it, counted from 1. Not set means the first one.
    coil?: number;
}

/** Tempo of the show, which only matters for lining up blocks. */
export interface ShowTempo {
    bpm: number;
    beatsPerBar: number;
}

/** A piece of an audio file, played on this computer and never on a coil */
export interface AudioClip {
    id: string;
    // Name in the audio archive
    filename: string;
    // All in seconds, offset is where in the file it starts
    start: number;
    duration: number;
    offset: number;
    fileDuration: number;
    // 0 to 1
    volume: number;
}

export interface AudioTrack {
    id: string;
    // Sorted by their start, they do not overlap
    clips: AudioClip[];
    muted?: boolean;
}

export interface Show {
    version: 1;
    id: string;
    name: string;
    tempo?: ShowTempo;
    // All of the same coil, played at the same time
    tracks: ShowTrack[];
    // Apart from those, as nothing here ever gets to a coil
    audio?: AudioTrack[];
}

export type ShowPlaybackState = 'stopped' | 'playing' | 'paused';

export interface ShowPlayerState {
    showID?: string;
    state: ShowPlaybackState;
    position: number;
}

export interface ShowStartRequest {
    show: Show;
    position: number;
    // All which are there, see ShowTrack.coil
    coils: CoilID[];
}

export const MAX_BURST_MS = 1000;
export const MAX_POWER = 2;

/** As soon as one track is solo only those are heard. Mute goes before solo. */
export function isAudible(show: Show, track: ShowTrack) {
    return !track.muted && (track.solo || !show.tracks.some((other) => other.solo));
}
export const MAX_TRACKS = 8;
export const MIN_BPS = 20;
export const DEFAULT_TEMPO: ShowTempo = {beatsPerBar: 4, bpm: 120};
export const MIN_BPM = 20;
export const MAX_BPM = 400;
export const MIN_BLOCK_SECONDS = 0.1;

// Times are kept in whole milliseconds, so that blocks next to each other really touch
export function roundTime(seconds: number): number {
    return Math.round(seconds * 1000) / 1000;
}

export function blockEnd(block: { start: number, duration: number }): number {
    return roundTime(block.start + block.duration);
}

export function showLength(show: Show): number {
    return Math.max(
        0,
        ...show.tracks.map((track) => Math.max(0, ...track.blocks.map(blockEnd))),
        ...(show.audio ?? []).map((track) => Math.max(0, ...track.clips.map(blockEnd))),
    );
}

export function newID(): string {
    return Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
}

export function hasBursts(block: NormalBlock): boolean {
    return block.burstOn > 0 && block.burstOff > 0;
}

function numberIn(value: unknown, min: number, max: number, fallback: number): number {
    return typeof value === 'number' && isFinite(value) ? Math.max(min, Math.min(max, value)) : fallback;
}

function readCurves(raw: any, limits: ShowCurveLimits): { curves?: ShowCurves } {
    const curves: ShowCurves = {};
    for (const parameter of Object.keys(limits) as CurveParameter[]) {
        const [min, max] = limits[parameter];
        const points = (Array.isArray(raw?.[parameter]) ? raw[parameter] : [])
            .filter((point: any) => isFinite(point?.time) && isFinite(point?.value))
            .map((point: any): CurvePoint => ({
                time: roundTime(numberIn(point.time, -86400, 86400, 0)), value: numberIn(point.value, min, max, min),
            }))
            .sort((a: CurvePoint, b: CurvePoint) => a.time - b.time)
            .filter((point: CurvePoint, i: number, all: CurvePoint[]) => i === 0 || point.time > all[i - 1].time);
        if (points.length > 0) {
            curves[parameter] = points;
        }
    }
    return Object.keys(curves).length > 0 ? {curves} : {};
}

type ShowCurveLimits = Partial<Record<CurveParameter, [number, number]>>;
const MIDI_CURVES: ShowCurveLimits = {ontime: [0, 10000], volume: [0, 1]};
const NORMAL_CURVES: ShowCurveLimits = {
    ...MIDI_CURVES, bps: [MIN_BPS, 10000], burstOff: [0, MAX_BURST_MS], burstOn: [0, MAX_BURST_MS],
};

function readBlock(raw: any): ShowBlock | undefined {
    const base = {
        duration: roundTime(numberIn(raw?.duration, MIN_BLOCK_SECONDS, 86400, 1)),
        id: typeof raw?.id === 'string' ? raw.id : newID(),
        ontime: numberIn(raw?.ontime, 0, 10000, 0),
        start: roundTime(numberIn(raw?.start, 0, 86400, 0)),
        volume: numberIn(raw?.volume, 0, 1, 1),
    };
    if (raw?.type === 'normal') {
        return {
            ...base,
            ...readCurves(raw.curves, NORMAL_CURVES),
            bps: numberIn(raw.bps, MIN_BPS, 10000, MIN_BPS),
            burstOff: numberIn(raw.burstOff, 0, MAX_BURST_MS, 0),
            burstOn: numberIn(raw.burstOn, 0, MAX_BURST_MS, 0),
            type: 'normal',
        };
    } else if (raw?.type === 'midi' && typeof raw.filename === 'string') {
        return {
            ...base,
            ...readCurves(raw.curves, MIDI_CURVES),
            fileDuration: numberIn(raw.fileDuration, 0, 86400, base.duration),
            filename: raw.filename,
            offset: numberIn(raw.offset, 0, 86400, 0),
            ...(Array.isArray(raw.mutedParts) && raw.mutedParts.length > 0 ?
                {mutedParts: raw.mutedParts.filter((part: unknown) => typeof part === 'string')} : {}),
            ...(raw.partSounds && typeof raw.partSounds === 'object' ? {partSounds: Object.fromEntries(
                Object.entries(raw.partSounds).filter(([, sound]) => sound === 'off' || INSTRUMENTS.includes(sound as any)),
            ) as MidiBlock['partSounds']} : {}),
            ...(Number.isInteger(raw.transpose) && raw.transpose !== 0 ?
                {transpose: Math.max(-24, Math.min(24, raw.transpose))} : {}),
            type: 'midi',
        };
    } else {
        return undefined;
    }
}

function readAudio(raw: any): AudioTrack[] {
    return (Array.isArray(raw) ? raw : []).map((track: any): AudioTrack => {
        let end = 0;
        const clips = (Array.isArray(track?.clips) ? track.clips : [])
            .filter((clip: any) => typeof clip?.filename === 'string')
            .map((clip: any): AudioClip => ({
                duration: roundTime(numberIn(clip.duration, MIN_BLOCK_SECONDS, 86400, 1)),
                fileDuration: numberIn(clip.fileDuration, 0, 86400, 86400),
                filename: clip.filename,
                id: typeof clip.id === 'string' ? clip.id : newID(),
                offset: numberIn(clip.offset, 0, 86400, 0),
                start: roundTime(numberIn(clip.start, 0, 86400, 0)),
                volume: numberIn(clip.volume, 0, 1, 1),
            }))
            .sort((a: AudioClip, b: AudioClip) => a.start - b.start);
        for (const clip of clips) {
            clip.start = Math.max(clip.start, end);
            end = blockEnd(clip);
        }
        return {
            clips,
            id: typeof track?.id === 'string' ? track.id : newID(),
            ...(track?.muted === true ? {muted: true} : {}),
        };
    }).filter((track) => track.clips.length > 0);
}

/** Reads a show from a file, which may have been edited by hand: afterward all values are within their limits. */
export function readShow(raw: any, id: string): Show {
    const rawTracks: any[] = Array.isArray(raw?.tracks) ? raw.tracks : [];
    const tracks = rawTracks.map((track): ShowTrack => {
        const blocks = (Array.isArray(track?.blocks) ? track.blocks : [])
            .map(readBlock)
            .filter((block: ShowBlock | undefined) => block !== undefined)
            .sort((a: ShowBlock, b: ShowBlock) => a.start - b.start);
        let end = 0;
        for (const block of blocks) {
            block.start = Math.max(block.start, end);
            end = blockEnd(block);
        }
        return {
            blocks,
            id: typeof track?.id === 'string' ? track.id : newID(),
            power: numberIn(track?.power, 0, MAX_POWER, 1),
            ...(track?.muted === true ? {muted: true} : {}),
            ...(track?.solo === true ? {solo: true} : {}),
            ...(track?.speakers === true ? {speakers: true} : {}),
            ...(Number.isInteger(track?.coil) && track.coil > 1 && track.coil <= 16 ? {coil: track.coil} : {}),
        };
    });
    const audio = readAudio(raw?.audio);
    return {
        id,
        ...(audio.length > 0 ? {audio} : {}),
        name: typeof raw?.name === 'string' && raw.name.trim() ? raw.name : id,
        ...(raw?.tempo ? {tempo: {
            beatsPerBar: numberIn(raw.tempo.beatsPerBar, 1, 32, DEFAULT_TEMPO.beatsPerBar),
            bpm: numberIn(raw.tempo.bpm, MIN_BPM, MAX_BPM, DEFAULT_TEMPO.bpm),
        }} : {}),
        tracks: tracks.length > 0 ? tracks : [{blocks: [], id: newID(), power: 1}],
        version: 1,
    };
}
