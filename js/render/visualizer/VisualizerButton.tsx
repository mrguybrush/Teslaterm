import React from "react";
import {Lightning} from "react-bootstrap-icons";
import {tr} from "../../common/i18n";
import {IPC_CONSTANTS_TO_MAIN} from "../../common/IPCConstantsToMain";
import {processIPC} from "../ipc/IPCProvider";

export function VisualizerButton() {
    const label = tr('Visualization: a coil sparking to the music, in a new window');
    return <button
        type={'button'}
        className={'fx-icon-btn'}
        title={label}
        aria-label={label}
        onClick={() => processIPC.send(IPC_CONSTANTS_TO_MAIN.visualizer.open, undefined)}
    ><Lightning/></button>;
}
