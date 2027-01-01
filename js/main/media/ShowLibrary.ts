import * as fs from "fs";
import * as path from "path";
import {readShow, Show} from "../../common/ShowTypes";

const SHOW_DIR = "shows";
const EXTENSION = ".json";

// The file name comes from the name the show had when it was created. It stays the same when renaming.
const filesByID = new Map<string, string>();

function makeFilename(name: string): string {
    let base = name.trim()
        .replace(/[<>:"/\\|?*\x00-\x1f]/g, "_")
        .replace(/[. ]+$/, "")
        .slice(0, 100) || "show";
    // Device names reserved by Windows, regardless of extension
    if (/^(con|prn|aux|nul|com\d|lpt\d)(\.|$)/i.test(base)) {
        base = "_" + base;
    }
    let filename = base + EXTENSION;
    for (let counter = 2; fs.existsSync(path.join(SHOW_DIR, filename)); ++counter) {
        filename = `${base}_${counter}${EXTENSION}`;
    }
    return filename;
}

export function listShows(): Show[] {
    fs.mkdirSync(SHOW_DIR, {recursive: true});
    const shows: Show[] = [];
    filesByID.clear();
    for (const filename of fs.readdirSync(SHOW_DIR)) {
        if (!filename.toLowerCase().endsWith(EXTENSION)) {
            continue;
        }
        try {
            const raw = JSON.parse(fs.readFileSync(path.join(SHOW_DIR, filename), {encoding: "utf-8"}));
            let id = typeof raw.id === 'string' && raw.id ? raw.id : filename;
            if (filesByID.has(id)) {
                // Somebody copied a file to get a second version of a show
                id = filename;
            }
            filesByID.set(id, filename);
            shows.push(readShow(raw, id));
        } catch (e) {
            console.warn("Failed to read show", filename, e);
        }
    }
    return shows.sort((a, b) => a.name.localeCompare(b.name, undefined, {numeric: true}));
}

export function saveShow(show: Show) {
    fs.mkdirSync(SHOW_DIR, {recursive: true});
    if (!filesByID.has(show.id)) {
        filesByID.set(show.id, makeFilename(show.name));
    }
    const target = path.join(SHOW_DIR, filesByID.get(show.id));
    // Never leaves half a show behind, whatever happens while writing
    fs.writeFileSync(target + ".tmp", JSON.stringify(show, null, 2));
    fs.renameSync(target + ".tmp", target);
}

export function deleteShow(id: string) {
    const filename = filesByID.get(id);
    if (filename) {
        fs.unlinkSync(path.join(SHOW_DIR, filename));
        filesByID.delete(id);
    }
}
