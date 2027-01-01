import fs from "fs";
import JSZip from "jszip";
import {InitialFRState, FRDisplayEventType, ParsedEvent, FlightEventType} from "../../../common/FlightRecorderTypes";
import {tr} from "../../../common/i18n";
import {MeterConfig} from "../../../common/IPCConstantsToRenderer";
import {synthTypeToString} from "../../../common/MediaTypes";
import {TelemetryFrame} from "../../../common/TelemetryTypes";
import {ACK_BYTE, RESET} from "../../min/MINConstants";
import {MINReceiver, ReceivedMINFrame} from "../../min/MINReceiver";
import {TelemetryChannel} from "../telemetry/TelemetryChannel";
import {EVENT_GET_INFO, parseEventInfo, SYNTH_CMD_FLUSH, UD3MinIDs} from "../types/UD3MINConstants";
import {FlightRecorderEvent} from "./FlightRecorder";
import {FlightRecorderJSON, StoredFlightEvent} from "./FlightRecordingWorker";

export interface MINFlightEvent {
    frame: ReceivedMINFrame;
    time: number;
    toUD3: boolean;
}

function arrayOrEmpty(objectOrArray) {
    if (!objectOrArray.map) {
        return [];
    } else {
        return objectOrArray;
    }
}

// Recordings made before time_ms existed only have the legacy time_us field (a relative
// microsecond value). Converting it to the same millisecond scale lets old files still load and
// play back, though its absolute value is meaningless (and, for very old files, may already be
// corrupted by the 32-bit overflow that time_ms was introduced to fix) - only relative deltas
// within such a file are still usable.
function eventTimeMs(stored: StoredFlightEvent): number {
    if (stored.time_ms !== undefined) {
        return stored.time_ms;
    }
    return stored.time_us / 1000;
}

export async function parseEventsFromFile(zipData: Buffer): Promise<[FlightRecorderEvent[], InitialFRState]> {
    const zip = await JSZip.loadAsync(zipData);
    const dataFile = zip.file('data.json');
    const jsonString = await dataFile.async('string');
    const jsonData: FlightRecorderJSON = JSON.parse(jsonString);
    return [
        jsonData.events.map(stored => ({
            data: Buffer.from(stored.data, 'base64'),
            time_ms: eventTimeMs(stored),
            type: stored.type,
        })),
        {
            meterConfigs: arrayOrEmpty(jsonData.initialMeterConfig),
            traceConfigs: arrayOrEmpty(jsonData.initialScopeConfig),
        },
    ];
}

// TODO include connection changes etc
// TODO highlight bad MIN data at some point
export function parseMINEvents(flightEvents: FlightRecorderEvent[]): MINFlightEvent[] {
    const minEvents: MINFlightEvent[] = [];
    const ttReceiver = new MINReceiver();
    const ud3Receiver = new MINReceiver();
    for (const flightEvent of flightEvents) {
        let eventReceiver: MINReceiver;
        switch (flightEvent.type) {
            case FlightEventType.data_to_ud3:
                eventReceiver = ud3Receiver;
                break;
            case FlightEventType.data_from_ud3:
                eventReceiver = ttReceiver;
                break;
        }
        if (!eventReceiver) {
            continue;
        }
        for (const byte of flightEvent.data) {
            const maybeFrame = eventReceiver.receiveByte(byte);
            if (maybeFrame) {
                minEvents.push({
                    frame: maybeFrame,
                    time: flightEvent.time_ms,
                    toUD3: flightEvent.type === FlightEventType.data_to_ud3,
                });
            }
        }
    }
    return minEvents;
}

function uint8sToString(data: Iterable<number>) {
    let result = '';
    for (const char of data) {
        result += String.fromCharCode(char);
    }
    return result;
}

function toSafeString(data: Iterable<number>): string {
    return makeStringSafe(uint8sToString(data));
}

// TODO move all of this to UI
function cleanFormatting(formatted: string): string {
    return formatted.replace(/\x1B(?:[@-Z\\-_]|\[[0-?]*[ -/]*[@-~])/g, '')
        // TODO any issues on Windows?
        .replace(/\r\n/g, '\n');
}

function makeStringSafe(unsafe: string): string {
    let result = '';
    for (const char of Buffer.from(unsafe)) {
        const charStr = String.fromCharCode(char);
        let special: string;
        if (charStr === '\r') {
            special = '\\r';
        } else if (char === 0x1B) {
            special = 'ESC';
        }
        if (!special && (charStr === '\n' || charStr === '\t' || (char >= 0x20 && char <= 0x7e))) {
            result += String.fromCharCode(char);
        } else {
            result += '[' + (special || ('0x' + char.toString(16))) + ']';
        }
    }
    return result;
}

function describeTelemetry(frame: TelemetryFrame, appID: number): string {
    // TODO
    return tr('Telemetry on {id}: {data}', {data: JSON.stringify(frame), id: appID});
}

export function parseEventsForDisplay(
    minEvents: MINFlightEvent[], skipTelemetry: boolean, initialMeterConfig: MeterConfig[] = [],
): ParsedEvent[] {
    const humanEvents: ParsedEvent[] = [];
    const telemetryParsers = [new TelemetryChannel(), new TelemetryChannel(), new TelemetryChannel()];
    if (!skipTelemetry) {
        // A meter already configured before the recording started (Ontime_eff typically among
        // them - see DerivedTelemetry) would otherwise never get its derived trace at all: nothing
        // in the recorded byte stream necessarily reconfigures it again. Which of the three
        // channels actually carries it isn't tracked anywhere, so all three are primed the same
        // way - harmless for the other two, since they simply never see a matching value update.
        const seedTime = minEvents[0]?.time ?? 0;
        for (const parser of telemetryParsers) {
            for (const frame of parser.primeFromKnownMeters(initialMeterConfig)) {
                humanEvents.push({
                    desc: tr(
                        'Carried over from before the recording started: {data}', {data: JSON.stringify(frame)},
                    ),
                    frame,
                    time: seedTime,
                    toUD3: false,
                    type: FRDisplayEventType.telemetry,
                });
            }
        }
    }
    for (const minEvent of minEvents) {
        // TODO handle seq mismatches and other MIN issues, partially already during conversion to MIN
        const frame = minEvent.frame;
        if (frame.id_control === ACK_BYTE || frame.id_control === RESET) {
            // TODO report resets
            continue;
        }
        const appID = frame.id_control & 0x7f;
        if (appID === UD3MinIDs.WATCHDOG) {
            continue;
        }
        const baseEvent = {time: minEvent.time, toUD3: minEvent.toUD3};
        // TODO should this just be the fallback path?
        if (appID < 4) {
            let printed = '';
            if (minEvent.toUD3) {
                printed = uint8sToString(frame.payload);
            } else {
                telemetryParsers[appID].processBytes(
                    frame.payload,
                    (s) => printed += s,
                    (tFrame) => {
                        if (!skipTelemetry) {
                            humanEvents.push({
                                ...baseEvent,
                                desc: describeTelemetry(tFrame, appID),
                                frame: tFrame,
                                type: FRDisplayEventType.telemetry,
                            });
                        }
                    },
                );
            }
            if (printed !== '') {
                printed = cleanFormatting(printed);
                printed = makeStringSafe(printed);
                humanEvents.push({
                    ...baseEvent,
                    desc: tr('Data on terminal {id}:', {id: appID}) + '\n',
                    printed,
                    type: FRDisplayEventType.terminal_data,
                });
            }
        } else if (appID === UD3MinIDs.FEATURE && !minEvent.toUD3) {
            humanEvents.push({
                ...baseEvent,
                desc: tr('Feature support: {data}', {data: toSafeString(frame.payload)}),
                type: FRDisplayEventType.feature_sync,
            });
        } else if (appID === UD3MinIDs.SOCKET && minEvent.toUD3) {
            const id = frame.payload[0];
            const data = toSafeString(frame.payload.slice(2, frame.payload.length - 1));
            humanEvents.push({
                ...baseEvent,
                desc: frame.payload[1] ?
                    tr('Starting terminal {id}: {data}', {data, id}) :
                    tr('Stopping terminal {id}: {data}', {data, id}),
                type: FRDisplayEventType.terminal_start_stop,
            });
        } else if (appID === UD3MinIDs.SYNTH && minEvent.toUD3 && frame.payload.length === 1) {
            let desc;
            if (frame.payload[0] === SYNTH_CMD_FLUSH) {
                desc = tr('Synth flush');
            } else {
                desc = tr('Setting synth to {name}', {name: synthTypeToString(frame.payload[0])});
            }
            humanEvents.push({...baseEvent, desc, type: FRDisplayEventType.set_synth});
        } else if (appID === UD3MinIDs.SID || appID === UD3MinIDs.MEDIA) {
            // TODO put MIDI; SID data and flow control somewhere!
        } else if (appID === UD3MinIDs.EVENT && minEvent.toUD3) {
            if (frame.payload.length === 1 && frame.payload[0] === EVENT_GET_INFO) {
                humanEvents.push({...baseEvent, desc: tr('Request for UD3 info'), type: FRDisplayEventType.event_info});
            } else {
                humanEvents.push({
                    ...baseEvent,
                    desc: tr('Unknown event request: {data}', {data: String(frame.payload)}),
                    type: FRDisplayEventType.event_info,
                });
            }
        } else if (appID === UD3MinIDs.EVENT && !minEvent.toUD3) {
            humanEvents.push({
                ...baseEvent,
                desc: tr('UD3 info received'),
                infoObject: parseEventInfo(frame.payload),
                type: FRDisplayEventType.event_info,
            });
        } else {
            humanEvents.push({
                ...baseEvent,
                desc: tr(
                    'Unexpected ID {id} ({app}), payload {data}',
                    {app: appID, data: String(frame.payload), id: frame.id_control},
                ),
                type: FRDisplayEventType.unknown,
            });
        }
    }
    return humanEvents;
}

// TODO temp
async function main() {
    const zipData = await fs.promises.readFile('tt-flight-recording-1689790979688.zip');
    const [flightEvents, initialState] = await parseEventsFromFile(zipData);
    const minEvents = parseMINEvents(flightEvents);
    const displayEvents = parseEventsForDisplay(minEvents, false);
    if (displayEvents.length === 0) { return; }
    console.log('Initial meter state:');
    for (const id of Object.keys(initialState.meterConfigs)) {
        console.log(`Meter ${id} is configured as ${JSON.stringify(initialState.meterConfigs[id])}`);
    }
    console.log('Initial trace state:');
    for (const id of Object.keys(initialState.traceConfigs)) {
        console.log(`Trace ${id} is configured as ${JSON.stringify(initialState.traceConfigs[id])}`);
    }
    const endTime = displayEvents[displayEvents.length - 1].time;
    for (const displayEvent of displayEvents) {
        let msg = 'MIN message ';
        msg += displayEvent.toUD3 ? '  to' : 'from';
        let time = ((displayEvent.time - endTime ) / 1e3).toFixed(4);
        while (time.length < 10) {
            time = ' ' + time;
        }
        msg += ' UD3 at ' + time + ' s: ';
        msg += displayEvent.desc;
        console.log(msg);
    }
}

//main().catch(err => console.log(err));
