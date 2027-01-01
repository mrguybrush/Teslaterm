import * as fs from "fs";
import {parseMidiSong} from "../../common/MidiSong";
import {newID, readShow, Show} from "../../common/ShowTypes";
import {readAudio, saveAudio} from "./AudioLibrary";
import {getMidiFilePath, saveRecordedMidi} from "./MidiLibrary";
import {listShows, saveShow} from "./ShowLibrary";

export const SHOW_FILE_EXTENSION = "flux";

const FORMAT = "teslaterm-flux-show";
const VERSION = 1;

/** What is in a .flux file, as JSON. It brings its MIDI files along, so it can be played on any other PC. */
interface ShowFile {
    format: typeof FORMAT;
    version: number;
    show: Show;
    // By the name they have in the show, encoded as base64
    midiFiles: Record<string, string>;
    audioFiles?: Record<string, string>;
}

/** Files that are not in the archive any more are left out. Their names are returned as well. */
export function writeShowFile(target: string, show: Show): string[] {
    const midiFiles: Record<string, string> = {};
    const missing = new Set<string>();
    for (const {blocks} of show.tracks) {
        for (const block of blocks) {
            if (block.type !== 'midi' || midiFiles[block.filename] !== undefined) {
                continue;
            }
            try {
                midiFiles[block.filename] = fs.readFileSync(getMidiFilePath(block.filename)).toString("base64");
            } catch (e) {
                missing.add(block.filename);
            }
        }
    }
    const audioFiles: Record<string, string> = {};
    for (const {clips} of show.audio ?? []) {
        for (const {filename} of clips) {
            try {
                audioFiles[filename] ??= readAudio(filename).toString("base64");
            } catch (e) {
                missing.add(filename);
            }
        }
    }
    const content: ShowFile = {audioFiles, format: FORMAT, midiFiles, show, version: VERSION};
    fs.writeFileSync(target, JSON.stringify(content, null, 2));
    return [...missing];
}

/** Adds the show and the MIDI files it needs. Nothing that is already there gets replaced. */
export function importShowFile(text: string): Show {
    let raw: Partial<ShowFile>;
    try {
        raw = JSON.parse(text.replace(/^\uFEFF/, ''));
    } catch (e) {
        raw = undefined;
    }
    if (raw?.format !== FORMAT || !Array.isArray(raw.show?.tracks)) {
        throw new Error("Not a show file");
    }
    const present = listShows();
    const idTaken = present.some(({id}) => id === raw.show.id);
    const show = readShow(raw.show, typeof raw.show.id === 'string' && raw.show.id && !idTaken ? raw.show.id : newID());
    const baseName = show.name;
    for (let count = 2; present.some(({name}) => name === show.name); ++count) {
        show.name = `${baseName} (${count})`;
    }
    const newNames = new Map<string, string>();
    for (const {blocks} of show.tracks) {
        for (const block of blocks) {
            if (block.type === 'midi') {
                if (!newNames.has(block.filename)) {
                    newNames.set(block.filename, importMidi(block.filename, raw.midiFiles?.[block.filename]));
                }
                block.filename = newNames.get(block.filename);
            }
        }
    }
    const audioNames = new Map<string, string>();
    for (const {clips} of show.audio ?? []) {
        for (const clip of clips) {
            const encoded = raw.audioFiles?.[clip.filename];
            if (typeof encoded === 'string' && !audioNames.has(clip.filename)) {
                try {
                    audioNames.set(clip.filename, saveAudio(clip.filename, Buffer.from(encoded, "base64")));
                } catch (e) {
                    console.warn("Failed to store audio of a show:", clip.filename, e);
                }
            }
            clip.filename = audioNames.get(clip.filename) ?? clip.filename;
        }
    }
    saveShow(show);
    return show;
}

/** Returns the name in the archive. If it can not be stored the block will be shown as missing its file. */
function importMidi(filename: string, encoded: unknown): string {
    // The file could come from anywhere and must not lead out of the archive
    const safeName = filename.replace(/[<>:"/\\|?*\x00-\x1f]/g, "_");
    if (typeof encoded !== 'string') {
        return safeName;
    }
    const bytes = Buffer.from(encoded, "base64");
    try {
        parseMidiSong(new Uint8Array(bytes));
    } catch (e) {
        console.warn("Damaged MIDI file in a show:", filename, e);
        return safeName;
    }
    const existing = getMidiFilePath(safeName);
    if (/\.midi?$/i.test(safeName) && fs.existsSync(existing) && fs.readFileSync(existing).equals(bytes)) {
        return safeName;
    }
    return saveRecordedMidi(safeName, new Uint8Array(bytes));
}
