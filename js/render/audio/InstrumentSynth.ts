import {InstrumentName} from "../../common/MidiSong";

// Plain instruments calculated on the fly, so the program needs no sound samples.

const MASTER = .35;
const RELEASE = .08;

const frequencyOf = (note: number) => 440 * Math.pow(2, (note - 69) / 12);

export class InstrumentSynth {
    private context?: AudioContext;
    private output: AudioNode;
    private readonly buffers = new Map<string, AudioBuffer>();
    private readonly sounding = new Set<{ gain: GainNode, sources: AudioScheduledSourceNode[] }>();
    private noise: AudioBuffer;

    /** The note ends by itself after the given time. velocity: 0 to 1 */
    public play(instrument: InstrumentName, note: number, velocity: number, seconds: number) {
        this.ensureContext();
        const context = this.context;
        const now = context.currentTime;
        const gain = context.createGain();
        gain.connect(this.output);
        let sources: AudioScheduledSourceNode[];
        let end = now + seconds + RELEASE;
        if (instrument === 'drums') {
            end = now + this.drum(note, velocity, gain);
            sources = [];
        } else if (instrument === 'strings') {
            const filter = context.createBiquadFilter();
            filter.type = 'lowpass';
            filter.frequency.value = Math.min(9000, frequencyOf(note) * 6);
            filter.connect(gain);
            sources = [-7, 0, 7].map((detune) => {
                const oscillator = context.createOscillator();
                oscillator.type = 'sawtooth';
                oscillator.frequency.value = frequencyOf(note);
                oscillator.detune.value = detune;
                oscillator.connect(filter);
                return oscillator;
            });
            gain.gain.setValueAtTime(0, now);
            gain.gain.linearRampToValueAtTime(.16 * velocity, now + Math.min(.12, seconds / 2));
            gain.gain.setValueAtTime(.16 * velocity, now + Math.max(seconds, .12));
            end = now + Math.max(seconds, .12) + .25;
            gain.gain.linearRampToValueAtTime(0, end);
        } else {
            const source = context.createBufferSource();
            source.buffer = this.tone(instrument, note);
            source.connect(gain);
            sources = [source];
            gain.gain.setValueAtTime(velocity, now);
            gain.gain.setValueAtTime(velocity, now + seconds);
            gain.gain.linearRampToValueAtTime(0, end);
        }
        const voice = {gain, sources};
        this.sounding.add(voice);
        sources.forEach((source) => {
            source.start(now);
            source.stop(end);
        });
        window.setTimeout(() => {
            this.sounding.delete(voice);
            gain.disconnect();
        }, (end - now) * 1000 + 100);
    }

    public stopAll() {
        for (const {gain, sources} of this.sounding) {
            gain.disconnect();
            sources.forEach((source) => source.stop());
        }
        this.sounding.clear();
    }

    // Returns how long it sounds
    private drum(note: number, velocity: number, gain: GainNode): number {
        const context = this.context;
        const now = context.currentTime;
        const fade = (level: number, length: number) => {
            gain.gain.setValueAtTime(level * velocity, now);
            gain.gain.exponentialRampToValueAtTime(.001, now + length);
        };
        const tom = (from: number, to: number, length: number, level: number) => {
            const oscillator = context.createOscillator();
            oscillator.frequency.setValueAtTime(from, now);
            oscillator.frequency.exponentialRampToValueAtTime(to, now + length);
            oscillator.connect(gain);
            oscillator.start(now);
            oscillator.stop(now + length);
            fade(level, length);
            return length;
        };
        const hiss = (type: BiquadFilterType, frequency: number, length: number, level: number) => {
            const source = context.createBufferSource();
            source.buffer = this.noise;
            const filter = context.createBiquadFilter();
            filter.type = type;
            filter.frequency.value = frequency;
            source.connect(filter);
            filter.connect(gain);
            source.start(now);
            source.stop(now + length);
            fade(level, length);
            return length;
        };
        if (note === 35 || note === 36) {
            return tom(150, 45, .22, 1);
        } else if (note === 38 || note === 40 || note === 37 || note === 39) {
            return hiss('bandpass', 1900, .18, .9);
        } else if (note === 42 || note === 44) {
            return hiss('highpass', 7500, .05, .35);
        } else if (note === 46 || note === 51 || note === 59) {
            return hiss('highpass', 6500, .3, .3);
        } else if (note >= 49 && note <= 57) {
            return hiss('highpass', 4500, .9, .4);
        } else {
            return tom(frequencyOf(note) * 1.4, frequencyOf(note) * .8, .25, .7);
        }
    }

    // Struck and plucked notes fade by themselves, so each is calculated once
    private tone(instrument: 'piano' | 'guitar' | 'bass', note: number): AudioBuffer {
        const key = instrument + note;
        if (!this.buffers.has(key)) {
            const rate = this.context.sampleRate;
            const frequency = frequencyOf(note);
            const length = Math.ceil(rate * (instrument === 'piano' ? 3 : 2.2));
            const buffer = this.context.createBuffer(1, length, rate);
            const samples = buffer.getChannelData(0);
            if (instrument === 'piano') {
                // Overtones of stiff strings are a bit sharp, and the high ones die first
                for (let partial = 1; partial <= 10 && frequency * partial < rate / 2.5; ++partial) {
                    const step = 2 * Math.PI * frequency * partial * Math.sqrt(1 + .0004 * partial * partial) / rate;
                    const level = .5 / Math.pow(partial, 1.6);
                    const decay = Math.exp(-(1.1 + .55 * partial + frequency / 600) / rate);
                    let amplitude = level;
                    for (let i = 0; i < length; ++i) {
                        samples[i] += amplitude * Math.sin(step * i) * Math.min(1, i / (rate * .004));
                        amplitude *= decay;
                    }
                }
            } else {
                // Karplus-Strong: noise going round in a loop of one period, softened every time
                const period = Math.max(2, Math.round(rate / frequency));
                const soft = instrument === 'bass' ? .5 : .15;
                const loop = new Float32Array(period);
                let previous = 0;
                for (let i = 0; i < period; ++i) {
                    previous = previous * soft * 1.6 + (Math.random() * 2 - 1) * (1 - soft * 1.6);
                    loop[i] = previous;
                }
                const keep = instrument === 'bass' ? .996 : .995;
                for (let i = 0; i < length; ++i) {
                    const at = i % period;
                    samples[i] = loop[at] * .8;
                    loop[at] = keep * (loop[at] + loop[(at + 1) % period]) / 2;
                }
            }
            this.buffers.set(key, buffer);
        }
        return this.buffers.get(key);
    }

    private ensureContext() {
        if (this.context) {
            void this.context.resume();
            return;
        }
        this.context = new AudioContext({latencyHint: 'interactive'});
        // Keeps many notes at once from clipping
        const limiter = this.context.createDynamicsCompressor();
        const master = this.context.createGain();
        master.gain.value = MASTER;
        master.connect(limiter);
        limiter.connect(this.context.destination);
        this.output = master;
        this.noise = this.context.createBuffer(1, this.context.sampleRate, this.context.sampleRate);
        const samples = this.noise.getChannelData(0);
        for (let i = 0; i < samples.length; ++i) {
            samples[i] = Math.random() * 2 - 1;
        }
    }
}
