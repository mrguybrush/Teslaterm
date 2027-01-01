/**
 * The UD3 does not use its ontime parameter as an ontime when playing MIDI. There it is a share of the permitted duty
 * cycle, so that each note gets
 *
 *     ontime / max_tr_pw * max_tr_duty / frequency
 *
 * limited to max_tr_pw (getFixedDutyOntime in SignalGenerator.c). For low notes this already reaches the limit with a
 * small part of the slider; above that the slider does nothing. The functions in this file calculate which value
 * results in the ontime that is actually wanted.
 */
export interface MidiOntimeLimits {
    // max_tr_pw, in µs
    maxOntime: number;
    // max_tr_duty, from 0 to 1
    maxDuty: number;
    // ot_damp and ot_damp_ref: how the ontime depends on the frequency. Only some firmware versions have them, for all
    // others it is 1.
    damping: number;
    dampingReference: number;
}

// The value of a UD3 without any configuration. Used if the coil does not tell its own.
export const DEFAULT_MAX_DUTY = 0.1;

export function midiNoteFrequency(note: number): number {
    return 440 * Math.pow(2, (note - 69) / 12);
}

/** What the ontime parameter has to be for a note with this frequency to get the wanted ontime. */
export function midiOntimeParameter(ontime: number, frequency: number, limits: MidiOntimeLimits): number {
    const {damping, dampingReference, maxDuty, maxOntime} = limits;
    if (ontime <= 0) {
        return 0;
    }
    if (ontime >= maxOntime) {
        return maxOntime;
    }
    const fullOntime = maxDuty * 1e6 / dampingReference * Math.pow(dampingReference / frequency, damping);
    return Math.min(maxOntime, maxOntime * ontime / fullOntime);
}

/** Everything but the maximum ontime comes from the configuration of the coil. */
export function readMidiOntimeLimits(config: ReadonlyArray<{name: string, current: string}>) {
    const read = (name: string) => {
        const value = Number.parseFloat(config.find((option) => option.name === name)?.current);
        return isFinite(value) ? value : undefined;
    };
    const maxDuty = read('max_tr_duty');
    return {
        dutyKnown: maxDuty > 0,
        limits: {
            damping: read('ot_damp') ?? 1,
            dampingReference: read('ot_damp_ref') || 220,
            maxDuty: maxDuty > 0 ? maxDuty / 100 : DEFAULT_MAX_DUTY,
        },
    };
}
