import {Remembered} from "../ui/Remembered";

// Matching the picture to the real coil: for any number of settings of the coil the user sets how the sparks looked,
// everything in between is interpolated.

/** What is set on the coil and in the show */
export interface CoilParameters {
    // us, undefined without a coil
    ontime?: number;
    bps: number;
    // ms
    burstOn: number;
    burstOff: number;
    // 0 to 1
    volume: number;
    // Of the show, 1 is normal
    power: number;
}

/** How the sparks look */
export interface Look {
    // Shares of the normal size
    length: number;
    branches: number;
    brightness: number;
    // Sparks to the ground per minute
    impacts: number;
}

export interface Reference {
    parameters: CoilParameters;
    look: Look;
}

export const NO_COIL: CoilParameters = {bps: 0, burstOff: 0, burstOn: 0, power: 1, volume: 1};
const NORMAL_IMPACTS = 17;
const MIN_IMPACT_POWER = .8;

/** Without any reference: only ontime and the power of the show change something. */
export function standardLook({ontime, power}: CoilParameters): Look {
    // 100 us is normal. Below that the sparks shrink with it, above they grow much slower. Even without any ontime
    // small ones remain, as music may still be playing on this PC.
    let total = power;
    if (ontime !== undefined) {
        total *= ontime < 100 ? Math.max(.15, ontime / 100) : 1 + (ontime - 100) / 300;
    }
    let impacts = 0;
    if (total >= MIN_IMPACT_POWER) {
        impacts = NORMAL_IMPACTS * (total < 1 ? 1 / (1 + (1 - total) * 10) : 1 + (total - 1) * 4);
    }
    return {branches: 1, brightness: 1, impacts, length: total < 1 ? total : 1 + (total - 1) * .6};
}

// Each value is divided by about what makes a clearly visible difference
function position({ontime, bps, burstOn, burstOff, volume, power}: CoilParameters) {
    const bursts = burstOn > 0 && burstOff > 0;
    return [
        (ontime ?? 100) / 50,
        Math.log2(Math.max(1, bps)),
        (bursts ? burstOn / (burstOn + burstOff) : 1) / .25,
        bursts ? Math.log2(burstOn + burstOff) / 2 : 0,
        volume / .25,
        power / .25,
    ];
}

function distanceSquared(a: CoilParameters, b: CoilParameters) {
    const other = position(b);
    return position(a).reduce((sum, value, i) => sum + (value - other[i]) ** 2, 0);
}

/**
 * Exactly the reference at its settings, in between the nearest ones count most. Length and ground strikes are taken as
 * corrections of the standard ones, so that they still follow the ontime beyond the last reference.
 */
export function lookFor(parameters: CoilParameters, references: Reference[]): Look {
    const standard = standardLook(parameters);
    if (references.length === 0) {
        return standard;
    }
    const exact = references.find((reference) => distanceSquared(parameters, reference.parameters) < 1e-6);
    if (exact) {
        return exact.look;
    }
    const weighted = references.map((reference) => ({
        reference, weight: 1 / distanceSquared(parameters, reference.parameters) ** 2,
    }));
    const total = weighted.reduce((sum, {weight}) => sum + weight, 0);
    const mean = (value: (reference: Reference) => number) =>
        weighted.reduce((sum, {reference, weight}) => sum + value(reference) * weight, 0) / total;
    return {
        branches: mean((r) => r.look.branches),
        brightness: mean((r) => r.look.brightness),
        impacts: Math.max(0, standard.impacts + mean((r) => r.look.impacts - standardLook(r.parameters).impacts)),
        length: standard.length * mean((r) => r.look.length / Math.max(.05, standardLook(r.parameters).length)),
    };
}

/** Saving at the settings of an existing reference replaces it */
export function withReference(references: Reference[], added: Reference): Reference[] {
    return [...references.filter((r) => distanceSquared(r.parameters, added.parameters) >= 1e-6), added];
}

function isReference(value: any): value is Reference {
    return typeof value?.parameters?.bps === 'number' && typeof value?.look?.length === 'number';
}

export const references = new Remembered<Reference[]>(
    'flux-visualizer-references', (stored) => Array.isArray(stored) ? stored.filter(isReference) : [],
);
