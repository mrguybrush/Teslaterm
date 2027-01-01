import {ShowOutput} from "../../common/ShowPlayer";
import {ShowBlock} from "../../common/ShowTypes";
import {CoilSynth} from "./CoilSynth";

/** Plays the blocks of a show on the speakers of this computer. */
export class ShowPreviewOutput implements ShowOutput {
    private readonly synth = new CoilSynth();
    private readonly getMaxOntime: () => number;
    private block?: ShowBlock;
    // Velocity of each sounding note, from 0 to 1
    private readonly notes = new Map<string, number>();

    // Per channel: how far the pitch is bent and how far it can be, both in semitones
    private readonly bend = new Map<number, number>();
    private readonly bendRange = new Map<number, number>();
    // Channels whose range is being set, which takes several controller messages
    private readonly rangeSelected = new Set<number>();

    constructor(getMaxOntime: () => number) {
        this.getMaxOntime = getMaxOntime;
        this.synth.prewarm();
    }

    public prepare() {}

    public start(block: ShowBlock) {
        this.block = block;
        if (block.type === 'normal') {
            this.synth.startPulses({
                burstOff: block.burstOff,
                burstOn: block.burstOn,
                frequency: block.bps,
                level: this.getLevel(),
            });
        }
    }

    public update(block: ShowBlock) {
        this.start(block);
        this.notes.forEach((velocity, key) => this.synth.setNoteLevel(key, this.getLevel() * velocity));
    }

    public midi([status, note, velocity]: number[]) {
        const kind = status >> 4;
        const key = `${status & 0xf}-${note}`;
        if (kind === 0x9 && velocity > 0) {
            this.notes.set(key, velocity / 127);
            this.synth.noteOn(key, note, this.getLevel() * velocity / 127);
            this.applyBend(status & 0xf, key);
        } else if (kind === 0xe) {
            const channel = status & 0xf;
            const value = ((velocity << 7) | note) - 8192;
            this.bend.set(channel, value / 8192 * (this.bendRange.get(channel) ?? 2));
            for (const sounding of this.notes.keys()) {
                if (sounding.startsWith(`${channel}-`)) {
                    this.applyBend(channel, sounding);
                }
            }
        } else if (kind === 0xb) {
            this.controller(status & 0xf, note, velocity);
        } else if (kind === 0x8 || kind === 0x9) {
            this.notes.delete(key);
            this.synth.noteOff(key);
        }
    }

    public tick() {}

    public stop() {
        this.notes.clear();
        this.bend.clear();
        this.synth.stopAll();
    }

    // Only what sets the range of the pitch bend: registered parameter 0
    private controller(channel: number, controller: number, value: number) {
        if (controller === 101 || controller === 100) {
            if (value === 0) {
                this.rangeSelected.add(channel);
            } else {
                this.rangeSelected.delete(channel);
            }
        } else if (controller === 6 && this.rangeSelected.has(channel)) {
            this.bendRange.set(channel, value);
        }
    }

    private applyBend(channel: number, key: string) {
        const bend = this.bend.get(channel);
        if (bend !== undefined) {
            this.synth.setNoteFrequency(key, Number(key.split('-')[1]) + bend);
        }
    }

    // Twice the ontime is louder, but by far not twice as loud
    private getLevel() {
        return this.block.volume * Math.sqrt(Math.min(1, this.block.ontime / this.getMaxOntime()));
    }
}
