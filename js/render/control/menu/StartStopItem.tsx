import React from "react";
import {PlayFill, StopFill} from "react-bootstrap-icons";
import {IPCToMainKey} from "../../../common/IPCConstantsToMain";
import {IPCToRendererKey} from "../../../common/IPCConstantsToRenderer";
import {processIPC} from "../../ipc/IPCProvider";
import {TTComponent} from "../../TTComponent";

export interface StartStopProps {
    // What can be started, e.g. "script". Completes the tooltips.
    subject: string;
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
        // Arrives as one string like "MIDI-File: some song"
        const separator = this.state.current.indexOf(': ');
        const kind = separator < 0 ? this.props.subject : this.state.current.substring(0, separator);
        const title = this.state.current.substring(separator < 0 ? 0 : separator + 2);
        return <div className={'fx-transport'} title={this.state.current}>
            {this.props.icon}
            <div className={'fx-transport-text'}>
                <div className={'fx-transport-kind'}>{kind}</div>
                <div className={'fx-transport-title'}>
                    {!title || title === 'none' ? 'None loaded' : title}
                </div>
            </div>
            {this.makeButton(`Start ${this.props.subject}`, <PlayFill/>, this.props.startKey)}
            {this.makeButton(`Stop ${this.props.subject}`, <StopFill/>, this.props.stopKey)}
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
