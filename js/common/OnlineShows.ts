export interface OnlineShow {
    name: string;
    // Relative to the list
    file: string;
    // Counts up when the file was changed, starting at 1
    version: number;
}

/** Reads index.json of the online shows, entries which can not be used are left out. */
export function readOnlineShows(raw: any): OnlineShow[] {
    const shows: any[] = Array.isArray(raw?.shows) ? raw.shows : [];
    return shows
        // A plain file name, so nothing outside the folder of the list can be asked for
        .filter((show) => typeof show?.name === 'string' && typeof show.file === 'string' &&
            /^[^/\\?#:%]+\.flux$/.test(show.file))
        .map((show) => ({
            file: show.file,
            name: show.name,
            version: Number.isInteger(show.version) && show.version > 0 ? show.version : 1,
        }));
}
