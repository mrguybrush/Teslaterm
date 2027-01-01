const RING_HZ = 2300;
// The air is pushed away at once and then flows back
const RETURN_LEVEL = .25;
const LOOP_SECONDS = 1.3;

import {soundSettings} from "./SoundSettings";

/**
 * Calculates the sound of sparks sample by sample: a hard edge with a short decay, the crack of the air, and some
 * metallic ringing.
 */
export class SparkSound {
    private readonly rate: number;
    private crackFade = 0;
    private ringFade = 0;
    private body = 0;
    private bodyFade = 0;
    private backflow = 0;
    private backflowFade = 0;
    private crack = 0;
    private ring = 0;
    private ringPhase = 0;
    private lastNoise = 0;
    private weak = false;

    constructor(rate: number) {
        this.rate = rate;
    }

    /** The next sample is the beginning of a spark. Frequency: how many of them there are per second. */
    public strike(frequency: number) {
        const {growl, hiss, hissMs, ring, sparkLength, variation} = soundSettings.value;
        const strength = (1 + variation * (Math.random() - .5)) * (this.weak ? 1 - growl : 1);
        this.weak = !this.weak;
        const bodySeconds = Math.min(.0012, sparkLength / frequency);
        // At high tones the cracks would merge into a hiss
        const clarity = Math.min(1, 350 / frequency);
        this.crackFade = Math.exp(-1 / (hissMs / 1000 * Math.sqrt(clarity) * this.rate));
        // Short ringing goes with loud, long with quiet
        this.ringFade = Math.exp(-1 / ((ring > .3 ? .0006 : .0015) * this.rate));
        this.bodyFade = Math.exp(-1 / (bodySeconds * this.rate));
        this.backflowFade = Math.exp(-1 / (3 * bodySeconds * this.rate));
        this.body += strength * (1 + RETURN_LEVEL);
        this.backflow += strength * RETURN_LEVEL;
        this.crack = hiss * Math.sqrt(clarity) * strength;
        this.ring = ring * Math.sqrt(clarity) * strength;
        this.ringPhase = 0;
    }

    public next(): number {
        const noise = 2 * Math.random() - 1;
        // The difference leaves only the sharp part of the noise
        const sharpNoise = noise - this.lastNoise;
        this.lastNoise = noise;
        const sample = this.body - this.backflow + this.crack * sharpNoise + this.ring * Math.sin(this.ringPhase);
        this.body *= this.bodyFade;
        this.backflow *= this.backflowFade;
        this.crack *= this.crackFade;
        this.ring *= this.ringFade;
        this.ringPhase += 2 * Math.PI * RING_HZ / this.rate;
        return sample;
    }
}

/** A tone is nothing but sparks in quick succession. The result can be repeated without a gap. */
export function makeSparkTone(context: BaseAudioContext, frequency: number): AudioBuffer {
    const rate = context.sampleRate;
    // An even number, as every second one is weaker
    const sparks = 2 * Math.max(1, Math.round(LOOP_SECONDS * frequency / 2));
    const length = Math.round(sparks * rate / frequency);
    const buffer = context.createBuffer(1, length, rate);
    const samples = buffer.getChannelData(0);
    const sound = new SparkSound(rate);
    // Starts with the end of the last spark still sounding, as it will be when repeated
    for (let warmUp = 0; warmUp < 2; ++warmUp) {
        sound.strike(frequency);
        for (let i = Math.round(rate / frequency); i > 0; --i) {
            sound.next();
        }
    }
    let spark = 0;
    for (let i = 0; i < length; ++i) {
        if (i >= spark * length / sparks) {
            sound.strike(frequency);
            ++spark;
        }
        samples[i] = sound.next();
    }
    return buffer;
}
