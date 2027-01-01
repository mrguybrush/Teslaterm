import {isNoteOff, isNoteOn, MidiSong, partOf} from "./MidiSong";
import {ShowBlock} from "./ShowTypes";

export const MAX_TRANSPOSE = 24;

const cache = new WeakMap<MidiSong, Map<string, MidiSong>>();

const moved = (note: number, by: number) => Math.max(0, Math.min(127, note + by));

/**
 * The song as a block wants it: without the parts which are switched off, and transposed. Always the same object for
 * the same song and settings.
 */
export function songFor(song: MidiSong | undefined, block: ShowBlock): MidiSong | undefined {
    const by = block.type === 'midi' ? block.transpose ?? 0 : 0;
    const muted = block.type === 'midi' ? block.mutedParts ?? [] : [];
    if (!song || (by === 0 && muted.length === 0)) {
        return song;
    }
    let versions = cache.get(song);
    if (!versions) {
        cache.set(song, versions = new Map());
    }
    const key = `${by} ${muted.join()}`;
    let result = versions.get(key);
    if (!result) {
        const heard = (part: { channel: number, track?: number }) => !muted.includes(partOf(part));
        result = {
            ...song,
            events: song.events
                .filter(({data, track}) => !(isNoteOn(data) || isNoteOff(data)) ||
                    heard({channel: data[0] & 0xf, track}))
                .map((event) => {
                    const {data} = event;
                    // Channel 10 is percussion, its notes are instruments rather than pitches
                    return (isNoteOn(data) || isNoteOff(data)) && (data[0] & 0xf) !== 9 ?
                        {...event, data: [data[0], moved(data[1], by), data[2]]} : event;
                }),
            notes: song.notes.filter(heard)
                .map((note) => note.channel === 9 ? note : {...note, note: moved(note.note, by)}),
        };
        versions.set(key, result);
    }
    return result;
}
