import {isNoteOff, isNoteOn, MidiSong} from "./MidiSong";
import {ShowBlock} from "./ShowTypes";

export const MAX_TRANSPOSE = 24;

const cache = new WeakMap<MidiSong, Map<number, MidiSong>>();

const moved = (note: number, by: number) => Math.max(0, Math.min(127, note + by));

/** The song of a block, transposed as the block asks for. Always the same object for the same song and interval. */
export function songFor(song: MidiSong | undefined, block: ShowBlock): MidiSong | undefined {
    const by = block.type === 'midi' ? block.transpose ?? 0 : 0;
    if (!song || by === 0) {
        return song;
    }
    let versions = cache.get(song);
    if (!versions) {
        cache.set(song, versions = new Map());
    }
    let result = versions.get(by);
    if (!result) {
        result = {
            ...song,
            events: song.events.map((event) => {
                const {data} = event;
                // Channel 10 is percussion, its notes are instruments rather than pitches
                return (isNoteOn(data) || isNoteOff(data)) && (data[0] & 0xf) !== 9 ?
                    {...event, data: [data[0], moved(data[1], by), data[2]]} : event;
            }),
            notes: song.notes.map((note) => note.channel === 9 ? note : {...note, note: moved(note.note, by)}),
        };
        versions.set(by, result);
    }
    return result;
}
