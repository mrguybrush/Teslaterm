import {shiftCurves} from "../../../common/ShowCurves";
import {blockEnd, MIN_BLOCK_SECONDS, roundTime, Show, ShowBlock} from "../../../common/ShowTypes";

// All functions leave the given blocks as they are and return changed copies.

/** Blocks that no longer fit behind the one before them move back just far enough. */
function makeRoom(blocks: ShowBlock[]): ShowBlock[] {
    let end = 0;
    return blocks.map((block) => {
        const moved = block.start < end ? {...block, start: end} : block;
        end = blockEnd(moved);
        return moved;
    });
}

/**
 * Where there already is a block, the new one goes before or after it, depending on which half of it was hit.
 * Everything behind moves aside.
 */
export function insertBlock(others: ShowBlock[], block: ShowBlock, wantedStart: number): ShowBlock[] {
    let start = roundTime(Math.max(0, wantedStart));
    const hit = others.find((other) => other.start < start && start < blockEnd(other));
    if (hit) {
        start = start < hit.start + hit.duration / 2 ? hit.start : blockEnd(hit);
    }
    return [
        ...others.filter((other) => other.start < start),
        ...makeRoom([{...block, start}, ...others.filter((other) => other.start >= start)]),
    ];
}

export function moveBlock(blocks: ShowBlock[], id: string, start: number): ShowBlock[] {
    const block = blocks.find((b) => b.id === id);
    return insertBlock(blocks.filter((b) => b.id !== id), block, start);
}

/** Changes values of a block. Its duration is limited by the length of the MIDI file. */
export function changeBlock(blocks: ShowBlock[], id: string, changes: Partial<ShowBlock>): ShowBlock[] {
    return makeRoom(blocks.map((block) => {
        if (block.id !== id) {
            return block;
        }
        const changed = {...block, ...changes} as ShowBlock;
        let maxDuration = Infinity;
        if (changed.type === 'midi') {
            const maxOffset = Math.max(0, changed.fileDuration - MIN_BLOCK_SECONDS);
            changed.offset = roundTime(Math.max(0, Math.min(maxOffset, changed.offset)));
            maxDuration = Math.max(MIN_BLOCK_SECONDS, changed.fileDuration - changed.offset);
        }
        changed.duration = roundTime(Math.max(MIN_BLOCK_SECONDS, Math.min(maxDuration, changed.duration)));
        return changed;
    }));
}

/** Moves the left edge, the right one stays where it is. A MIDI file keeps its position in time. */
export function trimStart(blocks: ShowBlock[], id: string, wantedStart: number): ShowBlock[] {
    const index = blocks.findIndex((other) => other.id === id);
    const block = blocks[index];
    const end = blockEnd(block);
    let min = index > 0 ? blockEnd(blocks[index - 1]) : 0;
    if (block.type === 'midi') {
        min = Math.max(min, block.start - block.offset);
    }
    const start = roundTime(Math.max(min, Math.min(end - MIN_BLOCK_SECONDS, wantedStart)));
    const changed = {
        ...block, curves: shiftCurves(block.curves, block.start - start), duration: roundTime(end - start), start,
    };
    if (changed.type === 'midi') {
        changed.offset = roundTime(Math.max(0, changed.offset + start - block.start));
    }
    return blocks.map((other) => other === block ? changed : other);
}

export function canSplit(block: ShowBlock | undefined, time: number): boolean {
    return block !== undefined &&
        time >= block.start + MIN_BLOCK_SECONDS && time <= blockEnd(block) - MIN_BLOCK_SECONDS;
}

export function splitBlock(blocks: ShowBlock[], id: string, time: number, secondID: string): ShowBlock[] {
    const result: ShowBlock[] = [];
    for (const block of blocks) {
        if (block.id === id && canSplit(block, time)) {
            const at = roundTime(time);
            const second = {
                ...block,
                curves: shiftCurves(block.curves, block.start - at),
                duration: roundTime(blockEnd(block) - at),
                id: secondID,
                start: at,
            };
            if (second.type === 'midi') {
                second.offset = roundTime(second.offset + at - block.start);
            }
            result.push({...block, duration: roundTime(at - block.start)}, second);
        } else {
            result.push(block);
        }
    }
    return result;
}

/** The wanted time, or a target close to it */
export function snap(time: number, targets: number[], tolerance: number): number {
    let best = time;
    let distance = tolerance;
    for (const target of targets) {
        if (Math.abs(target - time) < distance) {
            best = target;
            distance = Math.abs(target - time);
        }
    }
    return best;
}

const MERGE_MS = 1000;
const MAX_STEPS = 200;

/** Undo and redo for one show. */
export class ShowHistory {
    private past: Show[] = [];
    private future: Show[] = [];
    private lastKey?: string;
    private lastTime = 0;

    public get canUndo() {
        return this.past.length > 0;
    }

    public get canRedo() {
        return this.future.length > 0;
    }

    /** Changes with the same key, like those from dragging a slider, are undone together unless there was a pause. */
    public add(before: Show, key?: string, maxPause: number = MERGE_MS) {
        const now = Date.now();
        if (key === undefined || key !== this.lastKey || now - this.lastTime > maxPause) {
            this.past = [...this.past, before].slice(-MAX_STEPS);
        }
        this.lastKey = key;
        this.lastTime = now;
        this.future = [];
    }

    public undo(current: Show): Show {
        this.future.push(current);
        this.lastKey = undefined;
        return this.past.pop();
    }

    public redo(current: Show): Show {
        this.past.push(current);
        this.lastKey = undefined;
        return this.future.pop();
    }
}
