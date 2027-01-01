import React from "react";
import {Button} from "react-bootstrap";
import {FileEarmarkCode, MoonStars, MusicNoteBeamed, Sun} from "react-bootstrap-icons";
import {CoilID} from "../../../common/constants";
import {tr} from "../../../common/i18n";
import {getToMainIPCPerCoil, IPC_CONSTANTS_TO_MAIN} from "../../../common/IPCConstantsToMain";
import {ConnectionStatus, IPC_CONSTANTS_TO_RENDERER, IUD3State} from "../../../common/IPCConstantsToRenderer";
import {TTConfig} from "../../../common/TTConfig";
import {processIPC} from "../../ipc/IPCProvider";
import {TTComponent} from "../../TTComponent";
import {VisualizerButton} from "../../visualizer/VisualizerButton";
import {CoilPhase} from "../CoilPhase";
import {TabControlLevelBase} from "../SingleCoilTab";
import {CommandsMenuItem} from "./Commands";
import {RecordToggle} from "./RecordToggle";
import {StartStopMenuItem} from "./StartStopItem";

export interface MenuProps {
    level: TabControlLevelBase<{ coil: CoilID, state: IUD3State }, {}>;
    title: string;
    phase: CoilPhase;
    connectionStatus: ConnectionStatus;
    ttConfig: TTConfig;
    returnToConnect: () => any;
    darkMode: boolean;
    setDarkMode: (newVal: boolean) => any;
}

function getConnectionButtonText(status: ConnectionStatus) {
    switch (status) {
        case ConnectionStatus.CONNECTING:
        case ConnectionStatus.RECONNECTING:
            return tr('Abort connection');
        case ConnectionStatus.IDLE:
            return tr('Close');
        case ConnectionStatus.CONNECTED:
            return tr('Disconnect');
        case ConnectionStatus.BOOTLOADING:
            return tr('Abort bootloading');
    }
}

export function ThemeToggle(props: { darkMode: boolean, setDarkMode: (newVal: boolean) => any }) {
    const label = props.darkMode ? tr('Switch to light mode') : tr('Switch to dark mode');
    return <button
        type={'button'}
        className={'fx-icon-btn'}
        title={label}
        aria-label={label}
        onClick={() => props.setDarkMode(!props.darkMode)}
    >{props.darkMode ? <Sun/> : <MoonStars/>}</button>;
}

export class MenuBar extends TTComponent<MenuProps, {}> {
    public render(): React.ReactNode {
        const {level, phase} = this.props;
        const allowInteraction = this.props.connectionStatus === ConnectionStatus.CONNECTED;
        return <header className={'fx-top'}>
            <div className={'fx-ident'}>
                <span className={'fx-lamp ' + phase.key}/>
                <div style={{minWidth: 0}}>
                    <div className={'fx-ident-name'} title={this.props.title}>{this.props.title}</div>
                    <div className={'fx-ident-sub'}>
                        {this.props.connectionStatus === ConnectionStatus.CONNECTED ? tr('Connected') : phase.word}
                    </div>
                </div>
            </div>
            {level.level !== 'single-coil' && <>
                <StartStopMenuItem
                    name={tr('Media file')}
                    startText={tr('Start media file')}
                    stopText={tr('Stop media file')}
                    icon={<MusicNoteBeamed/>}
                    startKey={IPC_CONSTANTS_TO_MAIN.menu.startMedia}
                    stopKey={IPC_CONSTANTS_TO_MAIN.menu.stopMedia}
                    dataKey={IPC_CONSTANTS_TO_RENDERER.menu.setMediaTitle}
                    disabled={!allowInteraction}
                />
                <StartStopMenuItem
                    name={tr('Script')}
                    startText={tr('Start script')}
                    stopText={tr('Stop script')}
                    icon={<FileEarmarkCode/>}
                    startKey={IPC_CONSTANTS_TO_MAIN.script.startScript}
                    stopKey={IPC_CONSTANTS_TO_MAIN.script.stopScript}
                    dataKey={IPC_CONSTANTS_TO_RENDERER.menu.setScriptName}
                    disabled={!allowInteraction}
                />
            </>}
            <div className={'fx-top-spacer'}/>
            {level.level !== 'central-control' && <>
                <RecordToggle coil={level.coil} disabled={!allowInteraction}/>
                <CommandsMenuItem ttConfig={this.props.ttConfig} disabled={!allowInteraction} coil={level.coil}/>
            </>}
            {level.level !== 'single-coil' && <>
                <VisualizerButton/>
                <ThemeToggle darkMode={this.props.darkMode} setDarkMode={this.props.setDarkMode}/>
            </>}
            {this.makeDisconnectButton()}
        </header>;
    }

    private makeDisconnectButton() {
        const {connectionStatus, level} = this.props;
        if (level.level === 'central-control') {
            return undefined;
        }
        const coilIPC = getToMainIPCPerCoil(level.coil);
        if (level.level === 'single-coil' && connectionStatus === ConnectionStatus.IDLE) {
            return <Button variant={'warning'} onClick={() => processIPC.send(coilIPC.menu.reconnect, undefined)}>
                {tr('Reconnect')}
            </Button>;
        }
        return <Button
            variant={'warning'}
            onClick={() => connectionStatus === ConnectionStatus.IDLE ?
                this.props.returnToConnect() :
                processIPC.send(coilIPC.menu.disconnect, undefined)}
        >
            {getConnectionButtonText(connectionStatus)}
        </Button>;
    }
}
