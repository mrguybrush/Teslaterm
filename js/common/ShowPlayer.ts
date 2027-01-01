import {getSetupAt, MidiSong} from "./MidiSong";
import {blockAtTime, scaleOntimeCurve} from "./ShowCurves";
import {blockEnd, MidiBlock, Show, ShowBlock, showLength, ShowPlaybackState, ShowTrack, isAudible} from "./ShowTypes";
import {songFor} from "./ShowTranspose";

/** What the blocks of one track are played on: a coil, or the speakers of this computer. */
export interface ShowOutput {
    /** Nothing is playing, but this block will start in a moment. */
    prepare(block: ShowBlock, song?: MidiSong): void;

    start(block: ShowBlock, song?: MidiSong, songPosition?: number): void;

    /** The values of the block were changed while it is playing. */
    update(block: ShowBlock): void;

    midi(data: number[]): void;

    /** Called regularly while a MIDI file is playing. */
    tick(songPosition: number): void;

    /** If the next block follows directly it is given as well. */
    stop(next?: ShowBlock, nextSong?: MidiSong): void;
}

export type GetSong = (filename: string) => MidiSong | undefined;

const TICK_MS = 10;
// How often a value that follows a curve is changed. The coil gets a command for every step.
const CURVE_STEP_SECONDS = 0.04;
const PREPARE_SECONDS = 0.1;
const DIRECTLY_SECONDS = 0.2;

function songPosition(block: MidiBlock, position: number) {
    return position - block.start + block.offset;
}

// True for the two halves of a split block as well
function continuesSeamlessly(before: ShowBlock, after: ShowBlock) {
    if (before.type === 'midi') {
        return after.type === 'midi' && before.filename === after.filename && before.transpose === after.transpose &&
            String(before.mutedParts ?? '') === String(after.mutedParts ?? '') &&
            before.start - before.offset === after.start - after.offset;
    } else {
        return after.type === 'normal';
    }
}

/** Applies the power of a track to its blocks. A block that did not change stays the same object. */
class PowerScaler {
    private readonly scaled = new WeakMap<ShowBlock, { power: number, block: ShowBlock }>();

    public apply(show: Show): Show {
        return {...show, tracks: show.tracks.map((track) => ({
            ...track, blocks: track.blocks.map((block) => this.applyTo(block, track.power)),
        }))};
    }

    private applyTo(block: ShowBlock, power: number): ShowBlock {
        if (power === 1) {
            return block;
        }
        const known = this.scaled.get(block);
        if (known?.power === power) {
            return known.block;
        }
        const scaled = {
            ...block, curves: scaleOntimeCurve(block.curves, power), ontime: block.ontime * power,
        };
        this.scaled.set(block, {block: scaled, power});
        return scaled;
    }
}

/** Gives the output blocks without curves, whose values are right at the moment. */
class CurveFollower {
    private source?: ShowBlock;
    private step = 0;
    private result?: ShowBlock;

    /** As long as no value changes this is always the same object. */
    public follow(block: ShowBlock, position: number): ShowBlock {
        if (!block.curves) {
            return block;
        }
        const step = Math.floor((position - block.start) / CURVE_STEP_SECONDS);
        if (this.source !== block || this.step !== step) {
            const result = blockAtTime(block, step * CURVE_STEP_SECONDS);
            if (this.source !== block || JSON.stringify(result) !== JSON.stringify(this.result)) {
                this.result = result;
            }
            this.source = block;
            this.step = step;
        }
        return this.result;
    }
}

class TrackPlayer {
    private readonly curves = new CurveFollower();
    private readonly output: ShowOutput;
    private readonly getSong: GetSong;
    private current?: ShowBlock;
    private song?: MidiSong;
    private nextEvent = 0;
    private preparedID?: string;

    constructor(output: ShowOutput, getSong: GetSong) {
        this.output = output;
        this.getSong = getSong;
    }

    public advance(track: ShowTrack | undefined, position: number) {
        const source = this.blockAt(track, position);
        const block = source && this.curves.follow(source, position);
        if (this.current && !(block && continuesSeamlessly(this.current, block))) {
            this.leave(block ?? this.upcoming(track, position, DIRECTLY_SECONDS));
        }
        if (block && !this.current) {
            this.enter(block, position);
        } else if (block && block !== this.current) {
            this.current = block;
            this.output.update(block);
        } else if (!block) {
            const next = this.upcoming(track, position, PREPARE_SECONDS);
            if (next && next.id !== this.preparedID) {
                this.preparedID = next.id;
                this.output.prepare(next, this.songOf(next));
            }
        }
        if (this.current?.type === 'midi') {
            const inSong = songPosition(this.current, position);
            this.output.tick(inSong);
            const events = this.song.events;
            while (this.nextEvent < events.length && events[this.nextEvent].time <= inSong) {
                this.output.midi(events[this.nextEvent].data);
                ++this.nextEvent;
            }
        }
    }

    public leave(next?: ShowBlock) {
        if (this.current) {
            this.current = undefined;
            this.output.stop(next, next && this.songOf(next));
            this.preparedID = next?.id;
        }
    }

    public silence() {
        this.current = undefined;
        this.preparedID = undefined;
        this.output.stop();
    }

    public blockAt(track: ShowTrack | undefined, position: number) {
        return this.find(track, (b) => b.start <= position && position < blockEnd(b));
    }

    private enter(block: ShowBlock, position: number) {
        this.current = block;
        this.preparedID = undefined;
        if (block.type === 'midi') {
            const inSong = songPosition(block, position);
            this.song = this.songOf(block);
            // A few ms are always lost between two ticks. What belongs to the very start of a block must still play.
            const from = position - block.start < 0.05 ? block.offset : inSong;
            const index = this.song.events.findIndex((event) => event.time >= from);
            this.nextEvent = index >= 0 ? index : this.song.events.length;
            this.output.start(block, this.song, from);
            getSetupAt(this.song, from).forEach((data) => this.output.midi(data));
        } else {
            this.output.start(block);
        }
    }

    private upcoming(track: ShowTrack | undefined, position: number, within: number) {
        const block = this.find(track, (b) => b.start > position && b.start <= position + within);
        return block?.curves ? blockAtTime(block, 0) : block;
    }

    // Blocks whose file is missing or not loaded yet are treated as if they weren't there
    private find(track: ShowTrack | undefined, matches: (block: ShowBlock) => boolean) {
        return track?.blocks.find((b) => matches(b) && (b.type === 'normal' || this.songOf(b) !== undefined));
    }

    private songOf(block: ShowBlock) {
        return block.type === 'midi' ? songFor(this.getSong(block.filename), block) : undefined;
    }
}

/** Plays a show on any kind of output. The coil and the preview share this, so both always do the same. */
export class ShowPlayer {
    private readonly tracks: TrackPlayer[];
    private readonly scaler = new PowerScaler();
    private show: Show;
    private stateInt: ShowPlaybackState = 'stopped';
    // Position when playback was last started, and when that was
    private basePosition = 0;
    private baseTime = 0;
    private timer?: ReturnType<typeof setInterval>;

    constructor(show: Show, outputs: ShowOutput[], getSong: GetSong) {
        this.show = this.scaler.apply(show);
        this.tracks = outputs.map((output) => new TrackPlayer(output, getSong));
    }

    public onChange: () => void = () => undefined;

    // Returning false ends the show
    public beforeTick: () => boolean = () => true;

    public get state() {
        return this.stateInt;
    }

    public get showID() {
        return this.show.id;
    }

    public get position(): number {
        if (this.stateInt === 'playing') {
            return this.basePosition + (performance.now() - this.baseTime) / 1000;
        } else {
            return this.basePosition;
        }
    }

    /** Also while playing: changes can be heard immediately. */
    public setShow(show: Show) {
        this.show = this.scaler.apply(show);
    }

    public play(from: number = this.basePosition) {
        this.basePosition = from;
        this.baseTime = performance.now();
        clearInterval(this.timer);
        this.timer = setInterval(() => this.tick(), TICK_MS);
        this.setState('playing');
        this.tick();
    }

    public pause() {
        if (this.stateInt === 'playing') {
            this.halt('paused', this.position);
        }
    }

    public stop(position: number = 0) {
        if (this.stateInt !== 'stopped') {
            this.halt('stopped', position);
        }
    }

    public seek(position: number) {
        this.tracks.forEach((track, i) => {
            const next = track.blockAt(this.audible(i), position);
            track.leave(next && blockAtTime(next, position - next.start));
        });
        this.basePosition = position;
        this.baseTime = performance.now();
        this.onChange();
    }

    private audible(index: number) {
        const track = this.show.tracks[index];
        return track && !track.speakers && isAudible(this.show, track) ? track : undefined;
    }

    private halt(state: ShowPlaybackState, position: number) {
        clearInterval(this.timer);
        this.basePosition = position;
        this.stateInt = state;
        this.tracks.forEach((track) => track.silence());
        this.onChange();
    }

    private tick() {
        if (!this.beforeTick()) {
            this.stop();
            return;
        }
        const position = this.position;
        if (position >= showLength(this.show)) {
            this.stop();
        } else {
            this.tracks.forEach((track, i) => track.advance(this.audible(i), position));
        }
    }

    private setState(state: ShowPlaybackState) {
        this.stateInt = state;
        this.onChange();
    }
}
