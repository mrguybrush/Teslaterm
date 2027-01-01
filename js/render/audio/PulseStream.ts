export interface PulseSound {
    frequency: number;
    // In ms. Without bursts one of them is 0.
    burstOn: number;
    burstOff: number;
    // 0 to 1
    level: number;
}

const CHUNK_SECONDS = 0.03;
// Long enough to get over a short delay of the timer
const AHEAD_SECONDS = 0.1;
const TIMER_MS = 15;

/**
 * The sound of a coil in normal operation: one spark after the other, which at a low rate can be heard as single
 * cracks. It is calculated in small pieces, so that all values can change without an interruption.
 */
export class PulseStream {
    private readonly context: AudioContext;
    private readonly gain: GainNode;
    private readonly timer: ReturnType<typeof setInterval>;
    private sound: PulseSound;
    private nextChunk: number;
    private untilPulse = 0;
    private burstPosition = 0;
    private loudness = 0;

    constructor(context: AudioContext, destination: AudioNode, sound: PulseSound) {
        this.context = context;
        this.sound = sound;
        this.gain = context.createGain();
        this.gain.gain.setValueAtTime(0, context.currentTime);
        this.gain.gain.linearRampToValueAtTime(sound.level, context.currentTime + 0.004);
        this.gain.connect(destination);
        this.nextChunk = context.currentTime;
        this.timer = setInterval(() => this.fill(), TIMER_MS);
        this.fill();
    }

    public update(sound: PulseSound) {
        if (sound.level !== this.sound.level) {
            this.gain.gain.setTargetAtTime(sound.level, this.context.currentTime, 0.01);
        }
        // Going up from a very low rate must not wait for the end of the long pause
        this.untilPulse = Math.min(this.untilPulse, this.context.sampleRate / sound.frequency);
        this.sound = sound;
    }

    public stop() {
        clearInterval(this.timer);
        const now = this.context.currentTime;
        this.gain.gain.cancelScheduledValues(now);
        this.gain.gain.setValueAtTime(this.gain.gain.value, now);
        this.gain.gain.linearRampToValueAtTime(0, now + 0.008);
        setTimeout(() => this.gain.disconnect(), 50);
    }

    private fill() {
        const now = this.context.currentTime;
        if (this.nextChunk < now) {
            this.nextChunk = now;
        }
        while (this.nextChunk < now + AHEAD_SECONDS) {
            const source = this.context.createBufferSource();
            source.buffer = this.makeChunk();
            source.connect(this.gain);
            source.start(this.nextChunk);
            this.nextChunk += source.buffer.duration;
        }
    }

    private makeChunk(): AudioBuffer {
        const {burstOff, burstOn, frequency} = this.sound;
        const rate = this.context.sampleRate;
        const buffer = this.context.createBuffer(1, Math.round(CHUNK_SECONDS * rate), rate);
        const samples = buffer.getChannelData(0);
        const fade = Math.exp(-1 / (Math.min(0.0012, 0.3 / frequency) * rate));
        const bursts = burstOn > 0 && burstOff > 0;
        const burstSamples = burstOn / 1000 * rate;
        const periodSamples = (burstOn + burstOff) / 1000 * rate;
        for (let i = 0; i < samples.length; ++i) {
            if (bursts && ++this.burstPosition >= periodSamples) {
                this.burstPosition = 0;
                this.untilPulse = 0;
            }
            if (--this.untilPulse <= 0) {
                this.untilPulse += rate / frequency;
                if (!bursts || this.burstPosition < burstSamples) {
                    this.loudness += 0.75 + 0.5 * (Math.random() - 0.5);
                }
            }
            samples[i] = this.loudness;
            this.loudness *= fade;
        }
        return buffer;
    }
}
