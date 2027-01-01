import {tr} from "../../../common/i18n";
import {CurveParameter} from "../../../common/ShowTypes";

export function formatTime(seconds: number, decimals: number): string {
    const factor = Math.pow(10, decimals);
    const rounded = Math.round(Math.max(0, seconds) * factor);
    const minutes = Math.floor(rounded / factor / 60);
    const rest = (rounded / factor - minutes * 60).toFixed(decimals);
    return minutes + ':' + rest.padStart(decimals > 0 ? decimals + 3 : 2, '0');
}

export function songName(filename: string) {
    return filename.replace(/\.midi?$/i, '');
}

export function curveName(parameter: CurveParameter): string {
    switch (parameter) {
        case 'ontime':
            return tr('Ontime');
        case 'bps':
            return tr('Frequency');
        case 'volume':
            return tr('Volume');
        case 'burstOn':
            return tr('Burst on');
        case 'burstOff':
            return tr('Burst off');
    }
}

export function curveUnit(parameter: CurveParameter): string {
    return {bps: 'BPS', burstOff: 'ms', burstOn: 'ms', ontime: 'µs', volume: '%'}[parameter];
}

export function formatCurveValue(parameter: CurveParameter, value: number): string {
    return `${Math.round(parameter === 'volume' ? value * 100 : value)} ${curveUnit(parameter)}`;
}
