import {Remembered} from "../ui/Remembered";

/** How the coil sounds on this PC */
export interface SoundSettings {
    // Factor, 1 is normal
    volume: number;
    // dB around 220 Hz
    bass: number;
    // Everything below is cut off, Hz
    lowCut: number;
    // dB around 2100 Hz
    presence: number;
    // Everything above is cut off, Hz
    treble: number;
    // The crack of the air
    hiss: number;
    hissMs: number;
    // Metallic ringing of the spark
    ring: number;
    // Every second spark is weaker, which growls an octave below
    growl: number;
    // How long the sparks are
    sparkLength: number;
    drive: number;
    // How different one spark is from the next
    variation: number;
}

export const SOUND_PRESETS: Record<'classic' | 'recording', SoundSettings> = {
    classic: {
        bass: 4, drive: 4, growl: .3, hiss: .7, hissMs: .35, lowCut: 40, presence: 6, ring: .65, sparkLength: .26,
        treble: 20000, variation: .3, volume: 1,
    },
    // Matched to a phone recording of a real coil
    recording: {
        bass: 0, drive: 6, growl: .09, hiss: 2, hissMs: 1.45, lowCut: 200, presence: 5, ring: .06, sparkLength: .04,
        treble: 7000, variation: .02, volume: 1.5,
    },
};

export const soundSettings = new Remembered<SoundSettings>('flux-sound', (stored) => {
    const result = {...SOUND_PRESETS.classic};
    for (const key of Object.keys(result) as Array<keyof SoundSettings>) {
        const value = (stored as any)?.[key];
        if (typeof value === 'number' && isFinite(value)) {
            result[key] = value;
        }
    }
    return result;
});
