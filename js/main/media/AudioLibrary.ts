import * as fs from "fs";
import * as path from "path";

// Next to the shows. Audio for them is copied here, so the original may be moved or deleted.
const AUDIO_DIR = "audio";
export const AUDIO_EXTENSIONS = ["mp3", "wav", "ogg", "m4a", "flac"];

/** Names come from show files, which could be from anywhere, and must not lead out of the folder. */
function pathFor(filename: string): string {
    return path.join(AUDIO_DIR, path.basename(filename).replace(/[<>:"/\\|?*\x00-\x1f]/g, "_"));
}

/** Returns the name in the archive. A file that is there already is not stored twice, and none gets replaced. */
export function saveAudio(filename: string, bytes: Buffer): string {
    const extension = path.extname(filename).toLowerCase();
    if (!AUDIO_EXTENSIONS.includes(extension.slice(1))) {
        throw new Error("Not an audio file: " + filename);
    }
    fs.mkdirSync(AUDIO_DIR, {recursive: true});
    const base = path.basename(pathFor(filename), path.extname(filename));
    let name = base + extension;
    for (let count = 2; fs.existsSync(pathFor(name)); ++count) {
        if (fs.readFileSync(pathFor(name)).equals(bytes)) {
            return name;
        }
        name = `${base}_${count}${extension}`;
    }
    fs.writeFileSync(pathFor(name), bytes);
    return name;
}

export function readAudio(filename: string): Buffer {
    return fs.readFileSync(pathFor(filename));
}
