import MIDIInput = WebMidi.MIDIInput;

// The MIDI input picked on the connect screen, handed over to the control screen once connected.
// - 'auto': nothing picked by hand yet, use the first available device if MIDI input is switched on
// - undefined: "None" was picked explicitly
// - otherwise: ID of the picked device
// Deliberately only kept for the current run of Teslaterm, so every start begins with 'auto'.
type PreferredInput = 'auto' | undefined | { id: string };

let preferred: PreferredInput = 'auto';

export function setPreferredMidiInput(input: MIDIInput | undefined) {
    preferred = input && {id: input.id};
}

export function resetPreferredMidiInput() {
    preferred = 'auto';
}

/**
 * The input picked by hand, whether MIDI input is switched on or not. Without one, or if it is no longer plugged in,
 * the first available device, but only if MIDI input is switched on.
 */
export function findPreferredMidiInput(access: WebMidi.MIDIAccess, enabled: boolean): MIDIInput | undefined {
    if (preferred === undefined) {
        return undefined;
    }
    const available = [...access.inputs.values()].filter((input) => input.state !== 'disconnected');
    const id = preferred === 'auto' ? undefined : preferred.id;
    return available.find((input) => input.id === id) || (enabled ? available[0] : undefined);
}
