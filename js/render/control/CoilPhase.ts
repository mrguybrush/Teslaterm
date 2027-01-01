import {tr} from "../../common/i18n";
import {ConnectionStatus, IUD3State} from "../../common/IPCConstantsToRenderer";

export type PhaseKey = 'offline' | 'busy' | 'standby' | 'energized' | 'live' | 'killed';

export interface CoilPhase {
    key: PhaseKey;
    word: string;
    detail: string;
}

/**
 * What a coil is doing right now, in one word and one sentence. Shared by everything that shows a
 * coil's state so that the lamp, the state plate and the coil tabs can never disagree.
 *
 * Deliberately never says "safe": with the bus off the capacitors can still be charged.
 */
export function getCoilPhase(connection: ConnectionStatus, ud: IUD3State): CoilPhase {
    switch (connection) {
        case ConnectionStatus.IDLE:
            return {key: 'offline', word: tr('Offline'), detail: tr('No connection to the coil')};
        case ConnectionStatus.CONNECTING:
            return {key: 'busy', word: tr('Connecting'), detail: tr('Waiting for the UD3 to answer')};
        case ConnectionStatus.RECONNECTING:
            return {key: 'busy', word: tr('Reconnecting'), detail: tr('Connection lost, trying again')};
        case ConnectionStatus.BOOTLOADING:
            return {key: 'busy', word: tr('Updating'), detail: tr('Firmware is being written')};
    }
    if (ud.killBitSet) {
        return {key: 'killed', word: tr('Killed'), detail: tr('Reset the kill bit to run again')};
    } else if (ud.busActive && ud.transientActive) {
        return {key: 'live', word: tr('Live'), detail: tr('Bus energized, interrupter running')};
    } else if (ud.busActive) {
        return {key: 'energized', word: tr('Energized'), detail: tr('Bus is up, interrupter stopped')};
    } else if (ud.transientActive) {
        return {key: 'energized', word: tr('Running'), detail: tr('Interrupter running, bus off')};
    } else {
        return {key: 'standby', word: tr('Standby'), detail: tr('Bus off, interrupter stopped')};
    }
}
