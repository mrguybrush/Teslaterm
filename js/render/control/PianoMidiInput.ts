import {CoilID} from "../../common/constants";

// Lets an active Piano panel take over the notes of an external MIDI keyboard, so that they behave
// exactly like computer keyboard input (local preview, transpose, arpeggio, ...).

/** Returns false if the note should be sent directly to the coil instead. */
export type PianoNoteHandler = (note: number, on: boolean) => boolean;

const handlers = new Map<CoilID, PianoNoteHandler>();

export function setPianoNoteHandler(coil: CoilID, handler: PianoNoteHandler) {
    handlers.set(coil, handler);
}

export function clearPianoNoteHandler(coil: CoilID, handler: PianoNoteHandler) {
    if (handlers.get(coil) === handler) {
        handlers.delete(coil);
    }
}

/** Creates the message handler for one MIDI input assigned to the given coil. */
export function makePianoMidiRouter(coil: CoilID, sendToCoil: (data: Uint8Array) => void) {
    // Notes started directly on the coil also have to end there, even if the piano was activated
    // in the meantime - otherwise they would keep sounding forever.
    const directNotes = new Set<number>();
    return (data: Uint8Array) => {
        const command = data[0] >> 4;
        if (command !== 0x8 && command !== 0x9) {
            sendToCoil(data);
            return;
        }
        const on = command === 0x9 && data[2] > 0;
        const noteID = ((data[0] & 0xF) << 7) | data[1];
        if (!on && directNotes.delete(noteID)) {
            // Only so that a running recording gets to know about it
            handlers.get(coil)?.(data[1], false);
            sendToCoil(data);
            return;
        }
        if (!handlers.get(coil)?.(data[1], on)) {
            if (on) {
                directNotes.add(noteID);
            }
            sendToCoil(data);
        }
    };
}
