import {ShowOutput} from "../../common/ShowPlayer";
import {ShowBlock} from "../../common/ShowTypes";
import {CoilSynth} from "./CoilSynth";

/** Plays the blocks of a show on the speakers of this computer. */
export class ShowPreviewOutput implements ShowOutput {
    private readonly synth = new CoilSynth();
    private readonly getMaxOntime: () => number;
    private block?: ShowBlock;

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
        // For MIDI the changes apply to the next notes
        this.start(block);
    }

    public midi([status, note, velocity]: number[]) {
        const kind = status >> 4;
        const key = `${status & 0xf}-${note}`;
        if (kind === 0x9 && velocity > 0) {
            this.synth.noteOn(key, note, this.getLevel() * velocity / 127);
        } else if (kind === 0x8 || kind === 0x9) {
            this.synth.noteOff(key);
        }
    }

    public tick() {}

    public stop() {
        this.synth.stopAll();
    }

    // Twice the ontime is louder, but by far not twice as loud
    private getLevel() {
        return this.block.volume * Math.sqrt(Math.min(1, this.block.ontime / this.getMaxOntime()));
    }
}
