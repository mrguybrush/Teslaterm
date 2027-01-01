import {IPC_CONSTANTS_TO_MAIN} from "../../common/IPCConstantsToMain";
import {VisualizerEvent} from "../../common/VisualizerTypes";
import {processIPC} from "../ipc/IPCProvider";
import {PulseSound, PulseStream} from "./PulseStream";
import {makeSparkTone} from "./SparkSound";

// A singing Tesla coil makes one spark per cycle of the tone. Rows of calculated sparks come much closer to that than
// any oscillator or sampled instrument. Shared between the MIDI playlist's local preview, the shows and the piano.
const NOTE_LEVEL = .5;
const DRIVE = 6;
const MASTER_LEVEL = .24;

interface ActiveNote {
    // At which the source plays at its normal speed
    baseFrequency: number;
    source: AudioBufferSourceNode;
    gain: GainNode;
}

function frequencyOf(midiNote: number) {
    return 440 * Math.pow(2, (midiNote - 69) / 12);
}

let numSynths = 0;

function visualize(event: VisualizerEvent) {
    processIPC.send(IPC_CONSTANTS_TO_MAIN.visualizer.event, event);
}

export class CoilSynth {
    private readonly visualizerKey = `pc${numSynths++}-`;
    private audioContext: AudioContext | undefined;
    private noteBus: AudioNode | undefined;
    private pulses: PulseStream | undefined;
    private readonly tones = new Map<number, AudioBuffer>();
    private readonly activeNotes: Map<string, ActiveNote> = new Map();

    // level: 0 to 1
    public noteOn(key: string, midiNote: number, level: number = 1) {
        this.ensureContext();
        this.noteOff(key);
        visualize({key: this.visualizerKey + key, level, note: midiNote, type: 'noteOn'});
        const now = this.audioContext.currentTime;
        const gain = this.audioContext.createGain();
        gain.gain.setValueAtTime(NOTE_LEVEL * level, now);
        const source = this.audioContext.createBufferSource();
        source.buffer = this.getTone(midiNote);
        source.loop = true;
        source.connect(gain);
        gain.connect(this.noteBus);
        // From the very first sample, which is the edge of a spark
        source.start();

        this.activeNotes.set(key, {baseFrequency: frequencyOf(midiNote), gain, source});
    }

    public noteOff(key: string) {
        const active = this.activeNotes.get(key);
        if (!active) {
            return;
        }
        this.activeNotes.delete(key);
        visualize({key: this.visualizerKey + key, type: 'noteOff'});
        const now = this.audioContext.currentTime;
        active.gain.gain.cancelScheduledValues(now);
        active.gain.gain.setValueAtTime(active.gain.gain.value, now);
        active.gain.gain.linearRampToValueAtTime(0, now + 0.008);
        active.source.stop(now + 0.02);
    }

    // Smoothly re-pitches an already-sounding note - used for the piano's slide/glide effect,
    // where the same voice needs to bend continuously rather than retrigger.
    public setNoteFrequency(key: string, midiNote: number) {
        const active = this.activeNotes.get(key);
        if (!active || !this.audioContext) {
            return;
        }
        const rate = frequencyOf(midiNote) / active.baseFrequency;
        active.source.playbackRate.setTargetAtTime(rate, this.audioContext.currentTime, 0.01);
    }

    /** Changes the level of a note that is already sounding. */
    public setNoteLevel(key: string, level: number) {
        this.activeNotes.get(key)?.gain.gain.setTargetAtTime(NOTE_LEVEL * level, this.audioContext.currentTime, 0.01);
    }

    /** Starts normal operation, or changes the values of what is already playing. */
    public startPulses(sound: PulseSound) {
        this.ensureContext();
        const {burstOff, burstOn, frequency, level} = sound;
        visualize({
            key: this.visualizerKey + 'pulses', pulses: {bps: frequency, burstOff, burstOn, level}, type: 'pulses',
        });
        if (this.pulses) {
            this.pulses.update(sound);
        } else {
            this.pulses = new PulseStream(this.audioContext, this.noteBus, sound);
        }
    }

    public stopPulses() {
        if (this.pulses) {
            this.pulses.stop();
            this.pulses = undefined;
            visualize({key: this.visualizerKey + 'pulses', type: 'pulses'});
        }
    }

    public stopAll() {
        this.stopPulses();
        for (const key of [...this.activeNotes.keys()]) {
            this.noteOff(key);
        }
    }

    // A short, plain percussive tick for the metronome - deliberately bypasses the coil-buzz voice
    // path (noteBus/distortion) so it reads as a clean click distinct from the notes themselves,
    // and is never touched by anything that forwards to the coil since it's a one-shot local sound.
    public click(accent: boolean) {
        this.ensureContext();
        const now = this.audioContext.currentTime;
        const osc = this.audioContext.createOscillator();
        osc.type = 'square';
        osc.frequency.value = accent ? 1600 : 1000;
        const gain = this.audioContext.createGain();
        gain.gain.setValueAtTime(accent ? 0.5 : 0.3, now);
        gain.gain.exponentialRampToValueAtTime(0.001, now + 0.05);
        osc.connect(gain);
        gain.connect(this.audioContext.destination);
        osc.start(now);
        osc.stop(now + 0.05);
    }

    // Creating an AudioContext and letting the audio hardware actually spin up both take a moment
    // - if that first happens on the very first key press, that press gets stuck with the extra
    // delay. Call this as soon as preview mode is available (before any note is actually needed)
    // so that startup cost is paid upfront instead of showing up as latency on the first note.
    public prewarm() {
        this.ensureContext();
        if (this.audioContext.state === 'suspended') {
            void this.audioContext.resume();
        }
    }

    private ensureContext() {
        if (this.audioContext) {
            return;
        }
        // 'interactive' is the lowest-latency preset (smallest internal buffer) - already the
        // default with no options, but named explicitly here since it's the reason this exists.
        this.audioContext = new AudioContext({latencyHint: 'interactive'});
        const shaper = this.audioContext.createWaveShaper();
        shaper.curve = CoilSynth.makeDistortionCurve();
        shaper.oversample = '4x';
        // Filters which make it sound like a recording of a real coil: hardly any bass, most of it high up
        const filter = (type: BiquadFilterType, frequency: number, q: number, gain: number = 0) => {
            const node = this.audioContext.createBiquadFilter();
            node.type = type;
            node.frequency.value = frequency;
            node.Q.value = q;
            node.gain.value = gain;
            return node;
        };
        const filters = [
            filter('highpass', 196, 0),
            filter('highpass', 196, 0),
            filter('peaking', 2000, 1.4, 5.4),
            filter('peaking', 3570, 2, 1),
            filter('lowpass', 7000, 0),
        ];
        const master = this.audioContext.createGain();
        master.gain.value = MASTER_LEVEL;
        ([shaper, ...filters, master] as AudioNode[]).reduce((from, to) => from.connect(to));
        master.connect(this.audioContext.destination);
        this.noteBus = shaper;
    }

    private getTone(midiNote: number): AudioBuffer {
        if (!this.tones.has(midiNote)) {
            this.tones.set(midiNote, makeSparkTone(this.audioContext, frequencyOf(midiNote)));
        }
        return this.tones.get(midiNote);
    }

    // Hard, but never clipping, however many notes are sounding
    private static makeDistortionCurve(): Float32Array {
        const samples = 1025;
        const curve = new Float32Array(samples);
        for (let i = 0; i < samples; ++i) {
            const x = (i * 2) / (samples - 1) - 1;
            curve[i] = Math.tanh(DRIVE * x) / Math.tanh(DRIVE);
        }
        return curve;
    }
}
