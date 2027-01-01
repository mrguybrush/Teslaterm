import {net} from "electron";
import * as fs from "fs";
import {readOnlineShows} from "../../common/OnlineShows";
import {Show} from "../../common/ShowTypes";
import {importShowFile} from "./ShowFile";

// A branch of its own, so that a new show does not need a new version of the program
const BASE = "https://raw.githubusercontent.com/mrguybrush/Teslaterm/flux-shows/";
const TIMEOUT_MS = 20000;
const MAX_LENGTH = 100 * 1024 * 1024;
// Which version of which file was fetched. Not ending in .json, it would be taken for a show.
const STATE_FILE = "shows/online-shows.state";

async function download(file: string): Promise<string> {
    const response = await net.fetch(BASE + encodeURIComponent(file), {
        cache: "no-cache", signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    if (!response.ok) {
        throw new Error(`${response.status} ${response.statusText}`);
    }
    const text = await response.text();
    if (text.length > MAX_LENGTH) {
        throw new Error("File too large");
    }
    return text;
}

function readState(): Record<string, number> {
    try {
        return JSON.parse(fs.readFileSync(STATE_FILE, "utf-8")) ?? {};
    } catch (e) {
        return {};
    }
}

/**
 * Fetches what is new or has changed. A changed show is added next to the old one, which may have been edited, and a
 * deleted one does not come back.
 */
async function fetchNew(added: (show: Show) => void): Promise<number> {
    const offered = readOnlineShows(JSON.parse(await download("index.json")));
    const state = readState();
    let count = 0;
    let failure: Error;
    for (const {file, version} of offered) {
        if (state[file] >= version) {
            continue;
        }
        try {
            added(importShowFile(await download(file)));
            state[file] = version;
            fs.writeFileSync(STATE_FILE, JSON.stringify(state));
            ++count;
        } catch (e) {
            // The others are still wanted
            failure = e;
        }
    }
    if (failure) {
        throw failure;
    }
    return count;
}

let running: Promise<number> | undefined;

/** Returns how many shows were added. A second call while one is running does not fetch anything twice. */
export function fetchOnlineShows(added: (show: Show) => void): Promise<number> {
    running ??= fetchNew(added).finally(() => running = undefined);
    return running;
}
