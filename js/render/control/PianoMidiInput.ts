import {CoilID} from "../../common/constants";
import {pianoSettings} from "./PianoSettings";

// Lets the piano panel take over the notes of an external MIDI keyboard, so that they behave exactly
// like computer keyboard input (sound on this PC, transpose, arpeggio, ...).

export interface PianoMidiHandler {
    /** Nothing at all may reach the coil while this is off */
    isOutputToCoil: () => boolean;
    /** Returns false if the note should be sent directly to the coil instead. */
    onNote: (note: number, on: boolean, velocity?: number) => boolean;
}

const handlers = new Map<CoilID, PianoMidiHandler>();

export function setPianoMidiHandler(coil: CoilID, handler: PianoMidiHandler) {
    handlers.set(coil, handler);
}

export function clearPianoMidiHandler(coil: CoilID, handler: PianoMidiHandler) {
    if (handlers.get(coil) === handler) {
        handlers.delete(coil);
    }
}

/** Distributes the messages of the MIDI input assigned to the given coil. */
export class PianoMidiRouter {
    private readonly coil: CoilID;
    private readonly sendToCoil: (data: Uint8Array) => void;
    // Notes started directly on the coil also have to end there, even if the piano took over in the
    // meantime - otherwise they would keep sounding forever.
    private readonly directNotes = new Set<number>();
    // Channels on which a pedal or the pitch bend may have been changed
    private readonly changedChannels = new Set<number>();

    constructor(coil: CoilID, sendToCoil: (data: Uint8Array) => void) {
        this.coil = coil;
        this.sendToCoil = sendToCoil;
    }

    public handle(data: Uint8Array) {
        const handler = handlers.get(this.coil);
        const outputToCoil = handler !== undefined && handler.isOutputToCoil();
        const command = data[0] >> 4;
        const channel = data[0] & 0xF;
        if (command !== 0x8 && command !== 0x9) {
            if (outputToCoil) {
                this.changedChannels.add(channel);
                this.sendToCoil(data);
            }
            return;
        }
        const on = command === 0x9 && data[2] > 0;
        if (on && !pianoSettings.velocity.value) {
            data = new Uint8Array([data[0], data[1], 127]);
        }
        const noteID = (channel << 7) | data[1];
        if (!on && this.directNotes.delete(noteID)) {
            // Only so that a running recording gets to know about it
            handler?.onNote(data[1], false);
            this.sendToCoil(data);
            return;
        }
        if (!handler?.onNote(data[1], on, pianoSettings.velocity.value && on ? data[2] : undefined) && outputToCoil) {
            if (on) {
                this.directNotes.add(noteID);
            }
            this.sendToCoil(data);
        }
    }

    /** Ends everything this input is still doing on the coil */
    public silenceCoil() {
        for (const noteID of this.directNotes) {
            this.sendToCoil(new Uint8Array([0x80 | (noteID >> 7), noteID & 0x7F, 0]));
        }
        for (const channel of this.changedChannels) {
            // Sustain pedal up, pitch bend centred
            this.sendToCoil(new Uint8Array([0xB0 | channel, 0x40, 0]));
            this.sendToCoil(new Uint8Array([0xE0 | channel, 0, 0x40]));
        }
        this.directNotes.clear();
        this.changedChannels.clear();
    }
}
