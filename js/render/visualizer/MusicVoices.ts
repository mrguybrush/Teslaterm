import {VisualizerEvent, VisualizerPulses} from "../../common/VisualizerTypes";
import {CoilParameters, Look, lookFor, NO_COIL, references} from "./Calibration";

export interface Strike {
    // 0 to 1
    strength: number;
    // 0 to 1, from the lowest to the highest notes
    pitch: number;
    lifeMs: number;
    // Of a new note or burst, it has to be seen even if there are many sparks already
    first: boolean;
}

interface Voice {
    strength: number;
    pitch: number;
    start: number;
    nextStrike: number;
    ended: boolean;
    struck: boolean;
}

interface RunningPulses {
    pulses: VisualizerPulses;
    start: number;
    nextStrike: number;
    // The last burst that got a spark
    burst: number;
    ended: boolean;
}

const LOWEST_NOTE = 30;
const HIGHEST_NOTE = 96;
// A held note is strongest at its beginning, which is what makes the rhythm visible
const ATTACK_MS = 90;
const DECAY_MS = 450;
const HELD_STRENGTH = .5;
const MAX_VOICES = 8;
// More sparks per second can not be told apart
const MIN_PULSE_PAUSE_MS = 40;

/** Decides from the sounding notes when a spark has to leave the coil. */
export class MusicVoices {
    private readonly voices = new Map<string, Voice>();
    private readonly pulses = new Map<string, RunningPulses>();
    private showPower = 1;
    private settings?: Omit<CoilParameters, 'power'>;
    // Being set in the calibration right now
    public draft?: Look;

    public get parameters(): CoilParameters {
        return {...(this.settings ?? NO_COIL), power: this.showPower};
    }

    public get look(): Look {
        return this.draft ?? lookFor(this.parameters, references.value);
    }

    public handle(event: VisualizerEvent, now: number) {
        if (event.type === 'noteOn') {
            const pitch = (event.note - LOWEST_NOTE) / (HIGHEST_NOTE - LOWEST_NOTE);
            // Inserted again, so that the newest ones are always last
            this.voices.delete(event.key);
            this.voices.set(event.key, {
                ended: false,
                nextStrike: now,
                pitch: Math.max(0, Math.min(1, pitch)),
                start: now,
                strength: strengthOf(event.level),
                struck: false,
            });
        } else if (event.type === 'noteOff') {
            this.end(event.key);
        } else if (event.type === 'pulses') {
            if (event.pulses) {
                const running = this.pulses.get(event.key);
                // A change must not cause a spark of its own, and not wait for the end of a long pause either
                this.pulses.set(event.key, {
                    burst: running?.burst ?? -1,
                    ended: false,
                    nextStrike: running ? Math.min(running.nextStrike, now + 1000 / event.pulses.bps) : now,
                    pulses: event.pulses,
                    start: running?.start ?? now,
                });
            } else {
                const running = this.pulses.get(event.key);
                if (running) {
                    running.ended = true;
                }
            }
        } else if (event.type === 'power') {
            this.showPower = event.power;
        } else if (event.type === 'settings') {
            this.settings = event.settings;
        } else {
            for (const key of [...this.voices.keys()].filter((candidate) => candidate.startsWith(event.source + '-'))) {
                this.end(key);
            }
        }
    }

    public getStrikes(now: number): Strike[] {
        const strikes: Strike[] = [];
        for (const voice of [...this.voices.values()].slice(-MAX_VOICES)) {
            if (now >= voice.nextStrike) {
                const age = now - voice.start;
                const decay = Math.max(0, Math.min(1, (age - ATTACK_MS) / DECAY_MS));
                strikes.push({
                    first: !voice.struck,
                    lifeMs: 70 + Math.random() * 60,
                    pitch: voice.pitch,
                    strength: voice.strength * (1 - (1 - HELD_STRENGTH) * decay),
                });
                voice.nextStrike = now + 45 + Math.random() * 35;
                voice.struck = true;
            }
        }
        // Even a note shorter than one frame got its spark by now
        this.voices.forEach((voice, key) => {
            if (voice.ended) {
                this.voices.delete(key);
            }
        });
        this.pulses.forEach((running, key) => {
            const {bps, burstOff, burstOn, level} = running.pulses;
            const bursts = burstOn > 0 && burstOff > 0;
            const elapsed = now - running.start;
            // A burst may be over before the next frame, so they are counted rather than watched
            const burst = bursts ? Math.floor(elapsed / (burstOn + burstOff)) : 0;
            const first = burst > running.burst;
            const active = !bursts || elapsed % (burstOn + burstOff) < burstOn;
            if (first || (active && !running.ended && now >= running.nextStrike)) {
                strikes.push({
                    first, lifeMs: 60 + Math.random() * 50, pitch: Math.random(), strength: strengthOf(level),
                });
                running.burst = burst;
                running.nextStrike = now + Math.max(MIN_PULSE_PAUSE_MS, 1000 / Math.max(1, bps));
            }
            if (running.ended) {
                this.pulses.delete(key);
            }
        });
        return strikes;
    }

    private end(key: string) {
        const voice = this.voices.get(key);
        if (voice) {
            voice.ended = true;
        }
    }
}

// Quiet notes still have to be visible
function strengthOf(level: number) {
    return .3 + .7 * Math.max(0, Math.min(1, level));
}
