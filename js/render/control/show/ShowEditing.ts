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
    return insertBlocks(others, [block], wantedStart);
}

/** As insertBlock, but the blocks of the group keep their distances. Others can end up in the gaps between them. */
export function insertBlocks(others: ShowBlock[], group: ShowBlock[], wantedStart: number): ShowBlock[] {
    const start = findStart(others, wantedStart);
    const placed = shiftBlocks(group, start - group[0].start);
    let end = 0;
    const moved = others.map((other) => {
        let otherStart = Math.max(other.start, end);
        for (const block of placed) {
            if (block.start < roundTime(otherStart + other.duration) && blockEnd(block) > otherStart) {
                otherStart = blockEnd(block);
            }
        }
        const result = otherStart === other.start ? other : {...other, start: otherStart};
        end = blockEnd(result);
        return result;
    });
    return [...placed, ...moved].sort((a, b) => a.start - b.start);
}

function findStart(blocks: ShowBlock[], wantedStart: number): number {
    const start = roundTime(Math.max(0, wantedStart));
    const hit = blocks.find((block) => block.start < start && start < blockEnd(block));
    if (!hit) {
        return start;
    }
    return start < hit.start + hit.duration / 2 ? hit.start : blockEnd(hit);
}

/** Adds several blocks with their distances. Everything behind moves behind the last one of them. */
export function pasteBlocks(blocks: ShowBlock[], added: ShowBlock[], wantedStart: number): ShowBlock[] {
    const pasteStart = findStart(blocks, wantedStart);
    return [
        ...blocks.filter(({start}) => start < pasteStart),
        ...makeRoom([
            ...shiftBlocks(added, pasteStart - added[0].start), ...blocks.filter(({start}) => start >= pasteStart),
        ]),
    ];
}

function shiftBlocks(blocks: ShowBlock[], shift: number): ShowBlock[] {
    return blocks.map((block) => ({...block, start: roundTime(block.start + shift)}));
}

/** Moves several blocks together. */
export function moveBlocks(blocks: ShowBlock[], ids: string[], shift: number): ShowBlock[] {
    const group = blocks.filter(({id}) => ids.includes(id));
    return insertBlocks(blocks.filter(({id}) => !ids.includes(id)), group, group[0].start + shift);
}

/** Moves the first of these blocks and everything after it, but not into the block before. */
export function rippleMove(blocks: ShowBlock[], ids: string[], shift: number): ShowBlock[] {
    const first = blocks.findIndex(({id}) => ids.includes(id));
    const min = first > 0 ? blockEnd(blocks[first - 1]) : 0;
    const limited = Math.max(min - blocks[first].start, shift);
    return [...blocks.slice(0, first), ...shiftBlocks(blocks.slice(first), limited)];
}

/** Puts copies of the blocks behind the last one of them. */
export function duplicateBlocks(blocks: ShowBlock[], copies: ShowBlock[]): ShowBlock[] {
    return pasteBlocks(blocks, copies, blockEnd(copies[copies.length - 1]));
}

export interface Gap {
    start: number;
    end: number;
}

/** The empty part before a block. After the last block there is none. */
export function gapAt(blocks: ShowBlock[], time: number): Gap | undefined {
    const next = blocks.findIndex(({start}) => start > time);
    if (next < 0) {
        return undefined;
    }
    const gapStart = next > 0 ? blockEnd(blocks[next - 1]) : 0;
    return gapStart <= time ? {end: blocks[next].start, start: gapStart} : undefined;
}

/** Everything behind the gap moves to its start. */
export function closeGap(blocks: ShowBlock[], gap: Gap): ShowBlock[] {
    return [
        ...blocks.filter(({start}) => start < gap.end),
        ...shiftBlocks(blocks.filter(({start}) => start >= gap.end), gap.start - gap.end),
    ];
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
