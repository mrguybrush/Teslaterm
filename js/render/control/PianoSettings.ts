import {Remembered} from "../ui/Remembered";

// What the piano keeps between starts. The output to the coil is deliberately not among it: it is always off at start.
const flag = (fallback: boolean) => (stored: unknown) => typeof stored === 'boolean' ? stored : fallback;
const numberWithin = (min: number, max: number, fallback: number) =>
    (stored: unknown) => typeof stored === 'number' && stored >= min && stored <= max ? stored : fallback;

export const pianoSettings = {
    active: new Remembered<boolean>('flux-piano-active', flag(false)),
    bpm: new Remembered<number>('flux-piano-bpm', numberWithin(20, 300, 120)),
    layout: new Remembered<'en' | 'de'>('flux-piano-layout', (stored) => stored === 'en' ? 'en' : 'de'),
    transpose: new Remembered<number>('flux-piano-transpose', numberWithin(-24, 24, 0)),
    // MIDI note. Keys below it are the ones with the recorded rhythm; 0: all of them.
    split: new Remembered<number>('flux-piano-split', numberWithin(0, 127, 0)),
    // Whether the notes of a MIDI keyboard are as loud as they are struck
    velocity: new Remembered<boolean>('flux-piano-velocity', flag(true)),
};
