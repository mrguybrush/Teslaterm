import {getSetupAt, isNoteOff, isNoteOn, MidiSong, SongEvent, SongNote} from "./MidiSong";
import {scaleOntimeCurve, valueRange} from "./ShowCurves";
import {blockEnd, isAudible, MidiBlock, roundTime, Show, ShowBlock} from "./ShowTypes";
import {GetSong} from "./ShowPlayer";
import {songFor} from "./ShowTranspose";

// A coil can only do one thing at a time, so several tracks have to be made into one before they are played on it.

export interface MergedShow {
    // With exactly one track
    show: Show;
    getSong: GetSong;
    // Set if something had to be left out, as normal operation can not be combined with anything
    dropped: boolean;
}

interface Placed {
    block: ShowBlock;
    // The higher in the list of tracks, the more important
    track: number;
}

let numMerges = 0;

function withPower(block: ShowBlock, power: number): ShowBlock {
    return power === 1 ? block :
        {...block, curves: scaleOntimeCurve(block.curves, power), ontime: block.ontime * power};
}

/** Blocks overlapping each other, directly or through others */
function clusters(placed: Placed[]): Placed[][] {
    const result: Placed[][] = [];
    let end = -1;
    for (const entry of [...placed].sort((a, b) => a.block.start - b.block.start)) {
        if (entry.block.start < end) {
            result[result.length - 1].push(entry);
        } else {
            result.push([entry]);
        }
        end = Math.max(end, blockEnd(entry.block));
    }
    return result;
}

function mergeSongs(blocks: MidiBlock[], start: number, duration: number, getSong: GetSong): MidiSong {
    const events: SongEvent[] = [];
    const notes: SongNote[] = [];
    for (const block of blocks) {
        const song = songFor(getSong(block.filename), block);
        const shift = block.start - start - block.offset;
        const from = block.offset;
        const to = block.offset + block.duration;
        const volume = valueRange(block, 'volume')[1];
        const louder = (velocity: number) => Math.max(1, Math.round(velocity * volume));
        for (const data of getSetupAt(song, from)) {
            events.push({data, time: from + shift});
        }
        for (const {data, time} of song.events) {
            if (time >= from && time < to && !isNoteOn(data) && !isNoteOff(data)) {
                events.push({data, time: time + shift});
            }
        }
        for (const note of song.notes) {
            if (note.start < from || note.start >= to || volume <= 0) {
                continue;
            }
            const merged = {
                ...note, end: Math.min(note.end, to) + shift, start: note.start + shift,
                velocity: louder(note.velocity),
            };
            notes.push(merged);
            events.push({data: [0x90 | note.channel, note.note, merged.velocity], time: merged.start});
            events.push({data: [0x80 | note.channel, note.note, 0], time: merged.end});
        }
    }
    const rank = ({data}: SongEvent) => isNoteOn(data) ? 1 : 0;
    events.sort((a, b) => a.time - b.time || rank(a) - rank(b));
    return {beatsPerBar: 4, duration, events, notes, tempos: []};
}

// Only the tracks of the given coil, if one is given. Mute and solo are still judged by the whole show.
export function mergeTracks(show: Show, getSong: GetSong, coil?: number): MergedShow {
    const placed: Placed[] = [];
    show.tracks.forEach((track, index) => {
        const wanted = !track.speakers && (coil === undefined || (track.coil ?? 1) === coil);
        for (const block of wanted && isAudible(show, track) ? track.blocks : []) {
            if (block.type === 'normal' || getSong(block.filename) !== undefined) {
                placed.push({block: withPower(block, track.power), track: index});
            }
        }
    });
    const songs = new Map<string, MidiSong>();
    const blocks: ShowBlock[] = [];
    let dropped = false;
    for (const cluster of clusters(placed)) {
        if (cluster.length === 1) {
            blocks.push(cluster[0].block);
        } else if (cluster.every(({block}) => block.type === 'midi')) {
            const midi = cluster.map(({block}) => block as MidiBlock);
            const start = midi[0].start;
            const duration = roundTime(Math.max(...midi.map(blockEnd)) - start);
            const filename = `merged:${++numMerges}`;
            songs.set(filename, mergeSongs(midi, start, duration, getSong));
            blocks.push({
                duration, fileDuration: duration, filename, id: filename, offset: 0,
                // The lowest of the limits, so none of them is exceeded
                ontime: Math.min(...midi.map((block) => valueRange(block, 'ontime')[1])),
                start, type: 'midi', volume: 1,
            });
        } else {
            let end = 0;
            const kept: ShowBlock[] = [];
            for (const {block} of [...cluster].sort((a, b) => a.track - b.track)) {
                if (kept.every((other) => block.start >= blockEnd(other) || blockEnd(block) <= other.start)) {
                    kept.push(block);
                } else {
                    dropped = true;
                }
                end = Math.max(end, blockEnd(block));
            }
            blocks.push(...kept.sort((a, b) => a.start - b.start));
        }
    }
    return {
        dropped,
        getSong: (filename) => songs.get(filename) ?? getSong(filename),
        // Those for the speakers are not played here, but they count for the length of the show
        show: {...show, tracks: [{blocks, id: 'merged', power: 1}, ...show.tracks.filter((track) => track.speakers)
            .map((track) => ({...track, solo: false}))]},
    };
}
