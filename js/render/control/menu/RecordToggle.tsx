import React from "react";
import {Button} from "react-bootstrap";
import {CoilID} from "../../../common/constants";
import {tr} from "../../../common/i18n";
import {getToMainIPCPerCoil} from "../../../common/IPCConstantsToMain";
import {getToRenderIPCPerCoil} from "../../../common/IPCConstantsToRenderer";
import {processIPC} from "../../ipc/IPCProvider";
import {TTComponent} from "../../TTComponent";

export interface RecordToggleProps {
    coil: CoilID;
    disabled: boolean;
}

interface RecordToggleState {
    recording: boolean;
}

/** Starts and stops a flight session. The full controls are in the Flight Session tool. */
export class RecordToggle extends TTComponent<RecordToggleProps, RecordToggleState> {
    public constructor(props: RecordToggleProps) {
        super(props);
        this.state = {recording: false};
    }

    public componentDidMount() {
        this.addIPCListener(
            getToRenderIPCPerCoil(this.props.coil).flightRecorderActive,
            (recording) => this.setState({recording}),
        );
        processIPC.send(getToMainIPCPerCoil(this.props.coil).flightRecorder.requestState, undefined);
    }

    public render() {
        const {recording} = this.state;
        const ipc = getToMainIPCPerCoil(this.props.coil).flightRecorder;
        return <Button
            variant={'secondary'}
            className={'fx-rec'}
            aria-pressed={recording}
            // A session still running when the connection drops has to stay stoppable
            disabled={this.props.disabled && !recording}
            title={recording ? tr('Stop recording this flight session') : tr('Record a flight session')}
            onClick={() => processIPC.send(recording ? ipc.stopRecording : ipc.startRecording, undefined)}
        >
            <span className={'fx-rec-dot'}/>
            <span className={'fx-top-label'}>{recording ? tr('Recording') : tr('Record')}</span>
        </Button>;
    }
}
