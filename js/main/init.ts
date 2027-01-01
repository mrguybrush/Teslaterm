import {TTConfig} from "../common/TTConfig";
import {getMixer} from "./connection/connection";
import * as connection from "./connection/connection";
import {tickFlightRecorders} from "./connection/flightrecorder/FlightRecorder";
import {ipcs} from "./ipc/IPCProvider";
import * as IPC from "./ipc/IPCProvider";
import * as midi from "./midi/midi";
import * as sid from "./sid/sid";
import {loadConfig} from "./TTConfigLoader";
import {tickVisualizer} from "./Visualizer";

export let config: TTConfig;

export function init() {
    config = loadConfig("config.ini");
    IPC.init();
    setInterval(tick200, 200);
    setInterval(tick100, 100);
    setInterval(tick20, 20);
    setInterval(tick10, 10);
}

function tick200() {
    connection.updateSlow();
    tickFlightRecorders();
}

function tick100() {
    ipcs.tick100();
    getMixer()?.tick100();
}

function tick20() {
    // Often, as a very short run would be over unnoticed otherwise
    tickVisualizer();
    sid.update();
    midi.update();
}

function tick10() {
    connection.updateFast();
}
