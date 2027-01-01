import {tr} from "./i18n";
import {MeterConfig, ScopeTraceConfig} from "./IPCConstantsToRenderer";
import {TelemetryFrame} from "./TelemetryTypes";

export enum FlightEventType {
    data_from_ud3,
    data_to_ud3,
    transmit_error,
    connection_state_change,
}

/**
 * This type is only used at runtime, using the fact that we can quickly "copy" a SharedArrayBuffer to a worker thread
 * (unlike "standard" objects). Therefore, the binary event format can be changed without any concern of breaking
 * existing flight recording files.
 * For some vague thread-safety guarantee, note that we never write to any bytes before the writeIndex (and never
 * decrease the writeIndex), while the export worker only ever reads bytes before the writeIndex.
 */
export interface FlightRecordingBuffer {
    // Event format:
    // type: 1 byte/FlightEventType
    // time: 8 bytes/u64 - absolute wall-clock time in milliseconds since the Unix epoch
    //       (i.e. Date.now()), not relative to the recording. Needs the full 8 bytes since
    //       Date.now() values don't fit in 32 bits.
    // dataLength: 4 bytes/u32
    // data: dataLength bytes/u8[]
    buffer: SharedArrayBuffer;
    initialScopeConfig: FRScopeConfigs;
    initialMeterConfig: FRMeterConfigs;
    writeIndex: number;
}
export const FR_HEADER_BYTES = 1 + 8 + 4;

export enum FRDisplayEventType {
    terminal_data,
    terminal_start_stop,
    telemetry,
    feature_sync,
    set_synth,
    event_info,
    unknown,
}

export function getEventTypeDesc(ev: FRDisplayEventType) {
    switch (ev) {
        case FRDisplayEventType.terminal_data:
            return tr('Terminal data');
        case FRDisplayEventType.terminal_start_stop:
            return tr('Terminal start/stop');
        case FRDisplayEventType.telemetry:
            return tr('Telemetry');
        case FRDisplayEventType.feature_sync:
            return tr('Feature sync');
        case FRDisplayEventType.set_synth:
            return tr('Synth change');
        case FRDisplayEventType.event_info:
            return tr('Event/info');
        case FRDisplayEventType.unknown:
            return tr('Unknown');
    }
}

interface ParsedEventBase {
    time: number;
    toUD3: boolean;
    desc: string;
}

type ParsedEventExtra = {type: FRDisplayEventType.terminal_data, printed: string} |
    {type: FRDisplayEventType.telemetry, frame: TelemetryFrame} |
    {type: FRDisplayEventType.event_info, infoObject?: any} |
    {
        type: FRDisplayEventType.feature_sync |
            FRDisplayEventType.terminal_start_stop |
            FRDisplayEventType.set_synth |
            FRDisplayEventType.unknown,
    };

export type ParsedEvent = ParsedEventBase & ParsedEventExtra;

export type FREventSet = {
    [K in FRDisplayEventType]: boolean;
};

export function makeEmptyEventSet(): FREventSet {
    return {
        [FRDisplayEventType.terminal_data]: false,
        [FRDisplayEventType.terminal_start_stop]: false,
        [FRDisplayEventType.telemetry]: false,
        [FRDisplayEventType.feature_sync]: false,
        [FRDisplayEventType.set_synth]: false,
        [FRDisplayEventType.event_info]: false,
        [FRDisplayEventType.unknown]: false,
    };
}

export const allFREvents = (() => {
    const values: FRDisplayEventType[] = [];
    for (const candidate of Object.values(FRDisplayEventType)) {
        if (typeof(candidate) !== 'string') {
            values.push(candidate);
        }
    }
    return values;
})();

export type FRMeterConfigs = MeterConfig[];
export type FRScopeConfigs = ScopeTraceConfig[];

export interface InitialFRState {
    meterConfigs: FRMeterConfigs;
    traceConfigs: FRScopeConfigs;
}

export interface FlightSessionInfo {
    filename: string;
    coil: number;
    coilName?: string;
    startIso: string;
    durationMs: number;
    // User-assigned, set (or changed) any time after the session exists - absent for sessions
    // nobody has named, which fall back to showing their start time instead.
    name?: string;
    // Filled in when the session list is built, not stored in the index: the video is written by
    // the renderer after the index entry already exists, so the filesystem is the only truth.
    videoPath?: string;
}

