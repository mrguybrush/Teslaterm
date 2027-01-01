import React from "react";
import {PlayFill, StopFill} from "react-bootstrap-icons";
import {TextKey, tr} from "../../../common/i18n";
import {IPCToMainKey} from "../../../common/IPCConstantsToMain";
import {IPCToRendererKey} from "../../../common/IPCConstantsToRenderer";
import {processIPC} from "../../ipc/IPCProvider";
import {TTComponent} from "../../TTComponent";

// What the main process puts in front of a title, as in "MIDI file: some song"
const KINDS: Record<string, TextKey> = {
    'MIDI file': 'MIDI file',
    'SID file': 'SID file',
    'Script': 'Script',
};

export interface StartStopProps {
    // What can be started
    name: string;
    startText: string;
    stopText: string;
    icon: React.ReactNode;
    dataKey: IPCToRendererKey<string>;
    startKey: IPCToMainKey<undefined>;
    stopKey: IPCToMainKey<undefined>;
    disabled: boolean;
}

export interface StartStopState {
    current: string;
}

export class StartStopMenuItem extends TTComponent<StartStopProps, StartStopState> {
    constructor(props) {
        super(props);
        this.state = {current: ''};
    }

    public componentDidMount() {
        this.addIPCListener(this.props.dataKey, (s: string) => this.setState({current: s}));
    }

    public render(): React.ReactNode {
        const {current} = this.state;
        const separator = current.indexOf(': ');
        const kind = KINDS[current.substring(0, separator)];
        const name = kind ? tr(kind) : this.props.name;
        const title = current.substring(separator < 0 ? 0 : separator + 2);
        const shownTitle = !title || title === 'none' ? tr('None loaded') : title;
        return <div className={'fx-transport'} title={`${name}: ${shownTitle}`}>
            {this.props.icon}
            <div className={'fx-transport-text'}>
                <div className={'fx-transport-kind'}>{name}</div>
                <div className={'fx-transport-title'}>{shownTitle}</div>
            </div>
            {this.makeButton(this.props.startText, <PlayFill/>, this.props.startKey)}
            {this.makeButton(this.props.stopText, <StopFill/>, this.props.stopKey)}
        </div>;
    }

    private makeButton(label: string, icon: React.ReactNode, key: IPCToMainKey<undefined>) {
        return <button
            type={'button'}
            className={'fx-icon-btn small'}
            title={label}
            aria-label={label}
            disabled={this.props.disabled}
            onClick={() => processIPC.send(key, undefined)}
        >{icon}</button>;
    }
}
