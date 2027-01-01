import {CoilID} from "../../common/constants";
import {UD3_MAX_VOLUME} from "../media/mixer/MixerState";
import {getOptionalUD3Connection} from "./connection";
import {TerminalHandle} from "./types/UD3Connection";

export interface CoilSettings {
    ontime: number;
    bps: number;
    burstOntime: number;
    burstOfftime: number;
    volumeFraction: number;
}

/** The commands for changing these settings, in the order in which they are given. */
export function settingCommands(settings: Partial<CoilSettings>): string[] {
    return Object.entries(settings).map(([name, value]) => {
        switch (name as keyof CoilSettings) {
            case 'ontime':
                // One decimal place: the relative slider already produces fractional microseconds
                // (ontimeAbs * relative / 100) and rounding them away here is what limited the ontime to
                // whole microsecond steps. Firmware with a fractional "pw" parameter uses the decimal,
                // older firmware parses the value as an integer and ignores it.
                return 'set pw ' + value.toFixed(1);
            case 'bps':
                return 'set pwd ' + Math.floor(1000000 / value).toFixed(0);
            case 'burstOntime':
                return 'set bon ' + value.toFixed(0);
            case 'burstOfftime':
                return 'set boff ' + value.toFixed(0);
            case 'volumeFraction':
                return 'set vol ' + (value * UD3_MAX_VOLUME).toFixed(0);
        }
    });
}

export class CommandInterface {
    private readonly coil: CoilID;

    public constructor(coil: CoilID) {
        this.coil = coil;
    }

    public async stop() {
        await this.sendCommand('tterm stop\rcls\r');
    }

    public async startTelemetry() {
        await this.sendCommand('tterm start alarm\r');
    }

    public async busOff() {
        await this.sendCommand('bus off\r');
    }

    public async busOn() {
        await this.sendCommand('bus on\r');
    }

    public async eepromSave() {
        await this.sendCommand('eeprom save\r');
    }

    public async setKill() {
        await this.sendCommand('kill set\r');
    }

    public async resetKill() {
        await this.sendCommand('kill reset\r');
    }

    public async setOntime(ontime: number) {
        await this.sendSettings({ontime});
    }

    public async setBurstOntime(ontime: number) {
        await this.sendSettings({burstOntime: ontime});
    }

    public async setBurstOfftime(offtime: number) {
        await this.sendSettings({burstOfftime: offtime});
    }

    public async setBPS(bps: number) {
        await this.sendSettings({bps});
    }

    public async setVolumeFraction(volumeFraction: number) {
        await this.sendSettings({volumeFraction});
    }

    public async setParam(param: string, value: string) {
        await this.sendCommand('set ' + param + ' ' + value + '\r');
    }

    public async setTransientEnabled(enable: boolean) {
        getOptionalUD3Connection(this.coil)?.clearLastSynth();
        await this.sendCommand('tr ' + (enable ? 'start' : 'stop') + '\r');
    }

    public async sendCommand(c: string) {
        try {
            await getOptionalUD3Connection(this.coil)?.sendTelnet(Buffer.from(c), TerminalHandle.automatic);
        } catch (x) {
            console.log("Error while sending: ", x);
        }
    }

    private async sendSettings(settings: Partial<CoilSettings>) {
        await this.sendCommand(settingCommands(settings).join('\r') + '\r');
    }
}
