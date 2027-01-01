import React from "react";
import {Button, Form} from "react-bootstrap";
import {CoilID} from "../../../common/constants";
import {tr} from "../../../common/i18n";
import {getToMainIPCPerCoil} from "../../../common/IPCConstantsToMain";
import {getToRenderIPCPerCoil} from "../../../common/IPCConstantsToRenderer";
import {processIPC} from "../../ipc/IPCProvider";
import {TTComponent} from "../../TTComponent";

export interface TrPwEditorProps {
    coil: CoilID;
    disabled: boolean;
}

interface TrPwEditorState {
    value: string;
    saved: boolean;
}

const PARAM_NAME = "max_tr_pw";

export class TrPwEditor extends TTComponent<TrPwEditorProps, TrPwEditorState> {
    private savedTimeout: ReturnType<typeof setTimeout>;

    constructor(props: TrPwEditorProps) {
        super(props);
        this.state = {saved: false, value: ""};
    }

    public componentDidMount() {
        const channels = getToRenderIPCPerCoil(this.props.coil);
        this.addIPCListener(channels.singleConfigValue, (option) => {
            if (option.name === PARAM_NAME) {
                this.setState({value: option.current});
            }
        });
        // Also pick up the value passively if the user opens the full Settings dialog.
        this.addIPCListener(channels.udConfig, (options) => {
            const match = options.find((o) => o.name === PARAM_NAME);
            if (match) {
                this.setState({value: match.current});
            }
        });
        // requestConfig() now has a timeout safety net (see TelemetryFrame.ts), so an
        // auto-load on mount can no longer permanently stall the shared config queue.
        if (!this.props.disabled) {
            this.requestValue();
        }
    }

    // The menu (and with it this field) is already on screen while the coil is still connecting,
    // so the mount-time request above happens before the UD3 can answer and the field stays empty
    // until "Load" is pressed by hand. Asking again the moment the coil becomes interactive is
    // what actually fills it in on connect.
    public componentDidUpdate(prevProps: TrPwEditorProps) {
        if (prevProps.disabled && !this.props.disabled) {
            this.requestValue();
        }
    }

    public componentWillUnmount() {
        super.componentWillUnmount();
        clearTimeout(this.savedTimeout);
    }

    public render(): React.ReactNode {
        return <div className={"fx-rail-block fx-field-row"}>
            <Form.Label
                htmlFor={`max-tr-pw-${this.props.coil}`}
                title={tr('max_tr_pw: longest ontime the UD3 allows in TR mode, in µs')}
            >
                {tr('Ontime limit')}
            </Form.Label>
            <Form.Control
                id={`max-tr-pw-${this.props.coil}`}
                type={"number"}
                size={"sm"}
                value={this.state.value}
                disabled={this.props.disabled}
                onChange={(ev) => this.setState({value: ev.target.value})}
            />
            <Button
                size={"sm"}
                variant={"secondary"}
                disabled={this.props.disabled}
                onClick={() => this.requestValue()}
                title={tr('Read the current value from the coil')}
            >
                {tr('Load')}
            </Button>
            <Button
                size={"sm"}
                variant={this.state.saved ? "success" : "secondary"}
                disabled={this.props.disabled}
                onClick={() => this.save()}
                title={tr('Send to the coil and store in its EEPROM')}
            >
                {this.state.saved ? tr('Saved') : tr('Save')}
            </Button>
        </div>;
    }

    private requestValue() {
        processIPC.send(getToMainIPCPerCoil(this.props.coil).menu.requestSingleConfig, PARAM_NAME);
    }

    private save() {
        const coilIPC = getToMainIPCPerCoil(this.props.coil);
        const changes = new Map<string, string>([[PARAM_NAME, this.state.value]]);
        processIPC.send(coilIPC.commands.setParms, changes);
        processIPC.send(coilIPC.commands.saveEEPROM, undefined);
        clearTimeout(this.savedTimeout);
        this.setState({saved: true});
        this.savedTimeout = setTimeout(() => this.setState({saved: false}), 1200);
    }
}
