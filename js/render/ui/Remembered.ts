/**
 * A setting of the interface which is kept between starts. Listeners make sure that all coils show the same when there
 * are several.
 */
export class Remembered<T> {
    private current: T;
    private readonly listeners = new Set<() => any>();

    constructor(private readonly storageKey: string, parse: (stored: unknown) => T) {
        let stored: unknown;
        try {
            stored = JSON.parse(localStorage.getItem(storageKey));
        } catch (e) {
            console.warn('Ignoring damaged setting', storageKey, e);
        }
        this.current = parse(stored);
    }

    public get value() {
        return this.current;
    }

    public set(value: T) {
        this.current = value;
        localStorage.setItem(this.storageKey, JSON.stringify(value));
        this.listeners.forEach((listener) => listener());
    }

    /** Returns a function that ends it again. */
    public listen(listener: () => any): () => void {
        this.listeners.add(listener);
        return () => this.listeners.delete(listener);
    }
}
