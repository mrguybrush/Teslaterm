import {isNoteOff, isNoteOn, MidiSong, TempoChange} from "./MidiSong";

// Everything about time is in beats here, so the notes stay on the grid even if the tempo changes.
// All functions leave the given notes as they are and return changed copies.

export interface EditNote {
    id: number;
    start: number;
    length: number;
    note: number;
    channel: number;
    velocity: number;
}

export const MIN_NOTE_BEATS = 1 / 32;
const TICKS_PER_BEAT = 960;
const DEFAULT_SECONDS_PER_BEAT = 0.5;
// Differences below this only come from rounding
const TINY = 1e-6;

/** Converts between seconds and beats. */
export class TempoMap {
    private readonly parts: Array<TempoChange & { beat: number }> = [
        {beat: 0, secondsPerBeat: DEFAULT_SECONDS_PER_BEAT, time: 0},
    ];

    constructor(tempos: TempoChange[]) {
        for (const {secondsPerBeat, time} of tempos) {
            const beat = this.toBeats(time);
            if (beat <= this.parts[this.parts.length - 1].beat) {
                this.parts.pop();
            }
            this.parts.push({beat, secondsPerBeat, time});
        }
    }

    public get bpm() {
        return 60 / this.parts[0].secondsPerBeat;
    }

    public get isConstant() {
        return this.parts.every(({secondsPerBeat}) => secondsPerBeat === this.parts[0].secondsPerBeat);
    }

    public toBeats(time: number): number {
        const part = this.partWhere((p) => p.time <= time);
        return part.beat + (time - part.time) / part.secondsPerBeat;
    }

    public toSeconds(beat: number): number {
        const part = this.partWhere((p) => p.beat <= beat);
        return part.time + (beat - part.beat) * part.secondsPerBeat;
    }

    private partWhere(reached: (part: TempoChange & { beat: number }) => boolean) {
        let result = this.parts[0];
        for (const part of this.parts) {
            if (!reached(part)) {
                break;
            }
            result = part;
        }
        return result;
    }
}

let lastID = 0;

export function newNoteID() {
    return ++lastID;
}

export function readNotes(song: MidiSong, map: TempoMap): EditNote[] {
    return song.notes.map(({channel, end, note, start, velocity}) => {
        const beat = map.toBeats(start);
        return {channel, id: newNoteID(), length: map.toBeats(end) - beat, note, start: beat, velocity};
    });
}

/** The same key can not sound twice at once: a note ends where the next one on its key starts. */
export function cleanNotes(notes: EditNote[]): EditNote[] {
    const result: EditNote[] = [];
    const last = new Map<number, number>();
    for (const note of [...notes].sort((a, b) => a.start - b.start)) {
        const key = note.channel * 128 + note.note;
        const before = result[last.get(key)];
        if (before && before.start + before.length > note.start + TINY) {
            result[last.get(key)] = {...before, length: note.start - before.start};
        }
        last.set(key, result.length);
        result.push(note);
    }
    return result.filter(({length}) => length > TINY);
}

/** All given notes keep their distances, so none of them leaves the range of keys or the start. */
export function moveNotes(notes: EditNote[], ids: Set<number>, beats: number, semitones: number): EditNote[] {
    const moved = notes.filter(({id}) => ids.has(id));
    const shift = Math.max(beats, -moved.reduce((min, {start}) => Math.min(min, start), Infinity));
    const lowest = moved.reduce((min, {note}) => Math.min(min, note), 127);
    const highest = moved.reduce((max, {note}) => Math.max(max, note), 0);
    const up = Math.max(-lowest, Math.min(127 - highest, semitones));
    return notes.map((note) => ids.has(note.id) ? {...note, note: note.note + up, start: note.start + shift} : note);
}

export function resizeNotes(notes: EditNote[], ids: Set<number>, beats: number): EditNote[] {
    return notes.map((note) => ids.has(note.id) ?
        {...note, length: Math.max(Math.min(note.length, MIN_NOTE_BEATS), note.length + beats)} : note);
}

/** Moves the starts onto the grid. The notes keep their lengths. */
export function quantizeNotes(notes: EditNote[], ids: Set<number>, step: number): EditNote[] {
    return notes.map((note) => ids.has(note.id) ? {...note, start: Math.round(note.start / step) * step} : note);
}

/** Copies with new IDs. The first one starts at the given beat. */
export function copyNotesTo(notes: EditNote[], beat: number): EditNote[] {
    const first = notes.reduce((min, {start}) => Math.min(min, start), Infinity);
    return notes.map((note) => ({...note, id: newNoteID(), start: note.start - first + beat}));
}

function variableLength(value: number): number[] {
    const result = [value & 0x7f];
    for (let rest = value >> 7; rest > 0; rest >>= 7) {
        result.unshift((rest & 0x7f) | 0x80);
    }
    return result;
}

function bytesOf(value: number, count: number): number[] {
    const result: number[] = [];
    for (let i = count - 1; i >= 0; --i) {
        result.push((value >>> (8 * i)) & 0xff);
    }
    return result;
}

/**
 * A MIDI file with these notes. Everything else is taken from the song: tempo, instruments, controllers and pitch
 * bends. It never gets shorter, so a show using it keeps its timing.
 */
export function writeSong(song: MidiSong, map: TempoMap, notes: EditNote[]): Uint8Array {
    const toTick = (beat: number) => Math.max(0, Math.round(beat * TICKS_PER_BEAT));
    // At the same time notes end first and start last
    const events: Array<{ tick: number, rank: number, data: number[] }> = [];
    if (song.beatsPerBar !== 4) {
        const eighths = song.beatsPerBar % 1 !== 0;
        const count = Math.round(song.beatsPerBar * (eighths ? 2 : 1));
        events.push({data: [0xff, 0x58, 4, count, eighths ? 3 : 2, 24, 8], rank: 1, tick: 0});
    }
    for (const {secondsPerBeat, time} of song.tempos) {
        const data = [0xff, 0x51, 3, ...bytesOf(Math.round(secondsPerBeat * 1e6), 3)];
        events.push({data, rank: 1, tick: toTick(map.toBeats(time))});
    }
    for (const {data, time} of song.events) {
        if (!isNoteOn(data) && !isNoteOff(data)) {
            events.push({data, rank: 1, tick: toTick(map.toBeats(time))});
        }
    }
    for (const {channel, length, note, start, velocity} of cleanNotes(notes)) {
        const tick = toTick(start);
        events.push({data: [0x90 | channel, note, velocity], rank: 2, tick});
        events.push({data: [0x80 | channel, note, 0], rank: 0, tick: Math.max(tick + 1, toTick(start + length))});
    }
    const sorted = events
        .map((event, order) => ({...event, order}))
        .sort((a, b) => a.tick - b.tick || a.rank - b.rank || a.order - b.order);
    const track: number[] = [];
    let last = 0;
    for (const {data, tick} of sorted) {
        track.push(...variableLength(tick - last), ...data);
        last = tick;
    }
    track.push(...variableLength(Math.max(0, toTick(map.toBeats(song.duration)) - last)), 0xff, 0x2f, 0);
    return new Uint8Array([
        0x4d, 0x54, 0x68, 0x64, ...bytesOf(6, 4), ...bytesOf(0, 2), ...bytesOf(1, 2), ...bytesOf(TICKS_PER_BEAT, 2),
        0x4d, 0x54, 0x72, 0x6b, ...bytesOf(track.length, 4),
    ].concat(track));
}
