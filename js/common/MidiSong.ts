export interface SongEvent {
    // In seconds
    time: number;
    // The MIDI message as it is sent to the coil
    data: number[];
    // Which track of the file it is from, starting at 0
    track?: number;
}

export interface SongNote {
    start: number;
    end: number;
    note: number;
    channel: number;
    // 1 to 127
    velocity: number;
    track?: number;
}

/** A track of the file, or one instrument of it if it has several channels */
export type InstrumentName = 'piano' | 'guitar' | 'bass' | 'strings' | 'drums';
export const INSTRUMENTS: InstrumentName[] = ['piano', 'guitar', 'bass', 'strings', 'drums'];

export interface SongPart {
    id: string;
    name?: string;
    // Both counted from 1, as they are shown
    track: number;
    channel: number;
    notes: number;
    // Closest to what the file asks for
    instrument: InstrumentName;
}

/** A beat is always a quarter note. */
export interface TempoChange {
    // In seconds
    time: number;
    secondsPerBeat: number;
}

/** A MIDI file with all its tracks in one list, ordered by time. */
export interface MidiSong {
    duration: number;
    events: SongEvent[];
    notes: SongNote[];
    // Ordered by time. Without any the tempo is 120 BPM.
    tempos: TempoChange[];
    beatsPerBar: number;
    trackNames?: string[];
}

interface RawEvent {
    tick: number;
    order: number;
    data?: number[];
    // Microseconds per quarter note
    tempo?: number;
    beatsPerBar?: number;
    track?: number;
}

const DEFAULT_TEMPO = 500000;

class Reader {
    public position: number;
    public readonly end: number;
    private readonly bytes: Uint8Array;

    constructor(bytes: Uint8Array, start: number, end: number) {
        this.bytes = bytes;
        this.position = start;
        this.end = Math.min(end, bytes.length);
    }

    public get done() {
        return this.position >= this.end;
    }

    public peek() {
        return this.bytes[this.position];
    }

    public byte(): number {
        if (this.done) {
            throw new Error('Unexpected end of MIDI data');
        }
        return this.bytes[this.position++];
    }

    public uint(length: number): number {
        let result = 0;
        for (let i = 0; i < length; ++i) {
            result = result * 256 + this.byte();
        }
        return result;
    }

    public varInt(): number {
        let result = 0;
        for (let i = 0; i < 4; ++i) {
            const next = this.byte();
            result = result * 128 + (next & 0x7f);
            if (next < 0x80) {
                break;
            }
        }
        return result;
    }
}

function readTrack(reader: Reader, events: RawEvent[], index: number, names: string[]): number {
    let tick = 0;
    let status = 0;
    while (!reader.done) {
        tick += reader.varInt();
        // "Running status": the first byte is left out if it is the same as for the previous event
        const hasStatus = reader.peek() >= 0x80;
        const first = hasStatus ? reader.byte() : status;
        if (first === 0xff) {
            const type = reader.byte();
            const length = reader.varInt();
            if (type === 0x51 && length === 3) {
                events.push({order: events.length, tempo: reader.uint(3), tick});
            } else if (type === 0x58 && length === 4) {
                const beatsPerBar = reader.byte() * 4 / Math.pow(2, reader.byte());
                events.push({beatsPerBar, order: events.length, tick});
                reader.position += 2;
            } else if (type === 0x03 && !names[index]) {
                let name = '';
                for (let i = 0; i < length; ++i) {
                    name += String.fromCharCode(reader.byte());
                }
                names[index] = name.trim();
            } else {
                reader.position += length;
            }
            if (type === 0x2f) {
                break;
            }
        } else if (first >= 0xf0) {
            reader.position += reader.varInt();
        } else if (first >= 0x80) {
            status = first;
            const kind = first >> 4;
            const data = [first, reader.byte() & 0x7f];
            if (kind !== 0xc && kind !== 0xd) {
                data.push(reader.byte() & 0x7f);
            }
            events.push({data, order: events.length, tick, track: index});
        } else {
            throw new Error('MIDI event without status byte');
        }
    }
    return tick;
}

export function isNoteOn(data: number[]) {
    return data[0] >> 4 === 0x9 && data[2] > 0;
}

export function isNoteOff(data: number[]) {
    return data[0] >> 4 === 0x8 || (data[0] >> 4 === 0x9 && data[2] === 0);
}

// The end of a note goes first, so that a repeated note is not cut off by the end of the one before it
function rank(event: RawEvent) {
    return event.data && isNoteOn(event.data) ? 1 : 0;
}

function collectNotes(events: SongEvent[], duration: number): SongNote[] {
    const notes: SongNote[] = [];
    const sounding = new Map<number, SongNote>();
    for (const {data, time, track} of events) {
        const key = (data[0] & 0xf) * 128 + data[1];
        if (isNoteOn(data) || isNoteOff(data)) {
            const last = sounding.get(key);
            if (last) {
                last.end = time;
                sounding.delete(key);
            }
        }
        if (isNoteOn(data)) {
            const note = {channel: data[0] & 0xf, end: duration, note: data[1], start: time, track, velocity: data[2]};
            sounding.set(key, note);
            notes.push(note);
        }
    }
    return notes;
}

export function parseMidiSong(bytes: Uint8Array): MidiSong {
    const reader = new Reader(bytes, 0, bytes.length);
    if (reader.uint(4) !== 0x4d546864) {
        throw new Error('Not a MIDI file');
    }
    const headerLength = reader.uint(4);
    const headerEnd = reader.position + headerLength;
    reader.uint(4);
    const division = reader.uint(2);
    reader.position = headerEnd;

    const raw: RawEvent[] = [];
    let lastTick = 0;
    const trackNames: string[] = [];
    let trackIndex = 0;
    while (reader.end - reader.position >= 8) {
        const type = reader.uint(4);
        const length = reader.uint(4);
        const track = new Reader(bytes, reader.position, reader.position + length);
        if (type === 0x4d54726b) {
            try {
                lastTick = Math.max(lastTick, readTrack(track, raw, trackIndex++, trackNames));
            } catch (e) {
                // Damaged files still play up to the damage
                console.warn('MIDI track is incomplete:', e);
            }
        }
        reader.position += length;
    }
    raw.sort((a, b) => a.tick - b.tick || rank(a) - rank(b) || a.order - b.order);

    // Either ticks per quarter note, or frames per second (negative) and ticks per frame
    const fixedRate = division >= 0x8000 ? (256 - (division >> 8)) * (division & 0xff) : undefined;
    let secondsPerTick = fixedRate ? 1 / fixedRate : DEFAULT_TEMPO / 1e6 / (division || 480);
    let tick = 0;
    let time = 0;
    const events: SongEvent[] = [];
    const tempos: TempoChange[] = [];
    for (const event of raw) {
        time += (event.tick - tick) * secondsPerTick;
        tick = event.tick;
        if (event.data) {
            events.push({data: event.data, time, track: event.track});
        } else if (event.tempo && !fixedRate) {
            secondsPerTick = event.tempo / 1e6 / (division || 480);
            tempos.push({secondsPerBeat: event.tempo / 1e6, time});
        }
    }
    const duration = time + (Math.max(lastTick, tick) - tick) * secondsPerTick;
    // Songs that change it in between are rare
    const beatsPerBar = raw.find((event) => event.beatsPerBar > 0)?.beatsPerBar ?? 4;
    return {beatsPerBar, duration, events, notes: collectNotes(events, duration), tempos, trackNames};
}

export function partOf({channel, track}: { channel: number, track?: number }) {
    return `${track ?? 0}:${channel}`;
}

// By the numbers of General MIDI
function instrumentFor(song: MidiSong, {channel, track}: SongNote): InstrumentName {
    if (channel === 9) {
        return 'drums';
    }
    const change = song.events.find((event) => event.data[0] === 0xc0 + channel && (event.track ?? 0) === (track ?? 0))
        ?? song.events.find((event) => event.data[0] === 0xc0 + channel);
    // Without an instrument the name of the track is the best hint
    const name = change ? '' : song.trackNames?.[track ?? 0] ?? '';
    const named: Array<[RegExp, number]> = [[/bass/i, 32], [/guitar|gitarre/i, 24], [/string|violin|geige/i, 40]];
    const program = change?.data[1] ?? named.find(([pattern]) => pattern.test(name))?.[1] ?? 0;
    if (program >= 24 && program < 32) {
        return 'guitar';
    } else if (program >= 32 && program < 40) {
        return 'bass';
    } else if (program >= 40 && program < 56) {
        return 'strings';
    }
    return 'piano';
}

/** Everything that has notes, in the order of the file */
export function getSongParts(song: MidiSong): SongPart[] {
    const parts = new Map<string, SongPart>();
    for (const note of song.notes) {
        const id = partOf(note);
        if (!parts.has(id)) {
            const track = note.track ?? 0;
            parts.set(id, {channel: note.channel + 1, id, instrument: instrumentFor(song, note), name: song.trackNames?.[track], notes: 0, track: track + 1});
        }
        ++parts.get(id).notes;
    }
    return [...parts.values()].sort((a, b) => a.track - b.track || a.channel - b.channel);
}

/** The messages that set up the instruments as they are at the given time: programs, controllers and pitch bends. */
export function getSetupAt(song: MidiSong, time: number): number[][] {
    const latest = new Map<number, number[]>();
    for (const {data, time: eventTime} of song.events) {
        if (eventTime >= time) {
            break;
        }
        const kind = data[0] >> 4;
        if (kind === 0xb && data[1] < 120) {
            latest.set(data[0] * 128 + data[1], data);
        } else if (kind === 0xc || kind === 0xe) {
            latest.set(data[0] * 128, data);
        }
    }
    return [...latest.values()];
}

// How long before a note its frequency already counts. The command changing the ontime takes a moment to arrive, and
// until then a low note would start with the ontime meant for a higher one. In the other direction there is no such
// time: it would take away the beginning of the higher note.
const LEAD_SECONDS = 0.04;

/** Knows the lowest note at any point of a song. */
export class LowestNotes {
    // Each entry is valid until the time of the next one
    private readonly changes: Array<{ time: number, note: number }> = [];

    constructor(song: MidiSong) {
        const edges: Array<{ time: number, note: number, count: number }> = [];
        for (const {end, note, start} of song.notes) {
            edges.push({count: 1, note, time: start - LEAD_SECONDS}, {count: -1, note, time: end});
        }
        edges.sort((a, b) => a.time - b.time);
        const sounding: number[] = new Array(128).fill(0);
        let pauseStart: number | undefined = -Infinity;
        edges.forEach(({count, note, time}, i) => {
            sounding[note] += count;
            if (i + 1 < edges.length && edges[i + 1].time === time) {
                return;
            }
            const lowest = sounding.findIndex((amount) => amount > 0);
            if (lowest < 0) {
                pauseStart = pauseStart ?? time;
            } else {
                // During a pause the coil can already get ready for what comes after it
                this.changes.push({note: lowest, time: pauseStart ?? time});
                pauseStart = undefined;
            }
        });
    }

    public at(time: number): number | undefined {
        let first = 0;
        let end = this.changes.length;
        while (end - first > 1) {
            const middle = (first + end) >> 1;
            if (this.changes[middle].time <= time) {
                first = middle;
            } else {
                end = middle;
            }
        }
        return this.changes[first]?.note;
    }
}
