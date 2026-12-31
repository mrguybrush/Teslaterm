import React from "react";
import {Button, Modal, ProgressBar} from "react-bootstrap";
import {BoxArrowUp, Cpu, ExclamationTriangle, Save, Sliders2, Tools} from "react-bootstrap-icons";
import Dropdown from "react-bootstrap/Dropdown";
import {CoilID} from "../../../common/constants";
import {getToMainIPCPerCoil, IPCToMainKey} from "../../../common/IPCConstantsToMain";
import {
    getToRenderIPCPerCoil,
    UD3Alarm,
    UD3ConfigOption,
} from "../../../common/IPCConstantsToRenderer";
import {TTConfig} from "../../../common/TTConfig";
import {processIPC} from "../../ipc/IPCProvider";
import {TTComponent} from "../../TTComponent";
import {TTDropdown} from "../../TTDropdown";
import {Alarms} from "../Alarms";
import {UD3Config} from "../UD3Config";

interface CommandsState {
    warningText?: string;
    onOk?: () => any;

    originalSettings?: UD3ConfigOption[];

    alarmList?: UD3Alarm[];

    showFirmwareModal?: boolean;
    firmwareFileName?: string;
    // undefined: no upload running. -1: running, no fine-grained progress available. 0-100: known progress.
    firmwareProgress?: number;
}

export interface CommandsMenuProps {
    coil: CoilID;
    ttConfig: TTConfig;
    disabled: boolean;
}

/** Everything done to a coil's setup rather than while playing it. Power is in the PowerPanel. */
export class CommandsMenuItem extends TTComponent<CommandsMenuProps, CommandsState> {
    constructor(props: CommandsMenuProps) {
        super(props);
        this.state = {};
    }

    public componentDidMount() {
        const channels = getToRenderIPCPerCoil(this.props.coil);
        this.addIPCListener(channels.udConfig, cfg => this.setState({originalSettings: cfg}));
        this.addIPCListener(channels.alarmList, alarmList => this.setState({alarmList}));
        this.addIPCListener(channels.firmwarePicked, firmwareFileName => this.setState({firmwareFileName}));
        this.addIPCListener(channels.firmwareProgress, firmwareProgress => this.setState({firmwareProgress}));
    }

    public render(): React.ReactNode {
        const coilIPC = getToMainIPCPerCoil(this.props.coil);
        const send = <T, >(channel: IPCToMainKey<T>, arg: T) => () => processIPC.send(channel, arg);
        return <>
            <TTDropdown title={<><Tools/> Coil setup</>} alignEnd={true}>
                {this.makeItem(<Sliders2/>, 'Settings', send(coilIPC.menu.requestUDConfig, undefined))}
                {this.makeItem(<Save/>, 'Save EEPROM', () => this.setState({
                    onOk: send(coilIPC.commands.saveEEPROM, undefined),
                    warningText: 'The current configuration replaces the one stored in the EEPROM.',
                }))}
                {this.makeItem(
                    <ExclamationTriangle/>, 'Show alarms', send(coilIPC.menu.requestAlarmList, undefined), true,
                )}
                <Dropdown.Divider/>
                {this.makeItem(
                    <BoxArrowUp/>, 'Export Flight Recording', send(coilIPC.dumpFlightRecorder, this.props.coil), true,
                )}
                {this.makeItem(<Cpu/>, 'Firmware update...', () => this.setState({showFirmwareModal: true}))}
            </TTDropdown>
            {this.makeWarningModal()}
            {this.makeConfigModal()}
            {this.makeAlarmListModal()}
            {this.makeFirmwareModal()}
        </>;
    }

    private makeItem(icon: React.ReactNode, text: string, onClick: () => any, alwaysEnable: boolean = false) {
        return <Dropdown.Item as={Button} onClick={onClick} disabled={this.props.disabled && !alwaysEnable}>
            {icon} {text}
        </Dropdown.Item>;
    }

    private makeWarningModal() {
        const closeModal = () => this.setState({warningText: undefined, onOk: undefined});
        const confirm = () => {
            this.state.onOk();
            closeModal();
        };
        return <Modal
            show={this.state.warningText !== undefined}
            onHide={closeModal}
        >
            <Modal.Header>
                <Modal.Title>Save to EEPROM?</Modal.Title>
            </Modal.Header>
            <Modal.Body>
                {this.state.warningText}
            </Modal.Body>
            <Modal.Footer>
                <Button variant="secondary" onClick={closeModal}>Abort</Button>
                <Button variant="primary" onClick={confirm} disabled={this.props.disabled}>Save</Button>
            </Modal.Footer>
        </Modal>;
    }

    private makeConfigModal() {
        const closeModal = () => this.setState({originalSettings: undefined});
        return <Modal
            show={this.state.originalSettings !== undefined}
            size={'lg'}
            onHide={closeModal}
        >
            <Modal.Header closeButton={true}>
                <Modal.Title>Coil settings</Modal.Title>
            </Modal.Header>
            <Modal.Body>
                <UD3Config
                    original={this.state.originalSettings || []}
                    close={closeModal}
                    ttConfig={this.props.ttConfig}
                    coil={this.props.coil}
                />
            </Modal.Body>
        </Modal>;
    }

    private makeAlarmListModal() {
        const close = () => this.setState({alarmList: undefined});
        return <Modal
            show={this.state.alarmList !== undefined}
            size={'lg'}
            onHide={close}
        >
            <Modal.Header closeButton={true}>
                <Modal.Title>Alarms</Modal.Title>
            </Modal.Header>
            <Modal.Body>
                <Alarms alarms={this.state.alarmList || []} close={close}/>
            </Modal.Body>
        </Modal>;
    }

    private makeFirmwareModal() {
        const coilIPC = getToMainIPCPerCoil(this.props.coil);
        const uploading = this.state.firmwareProgress !== undefined;
        const close = () => {
            if (!uploading) {
                this.setState({showFirmwareModal: false});
            }
        };
        return <Modal show={this.state.showFirmwareModal ?? false} onHide={close}>
            <Modal.Header closeButton={!uploading}>
                <Modal.Title>Firmware update</Modal.Title>
            </Modal.Header>
            <Modal.Body>
                <p>
                    Pick a <code>.cyacd</code> file to update the UD3's own firmware, or a{' '}
                    <code>.hex</code> file to update Fibernet's firmware. Nothing is sent to the
                    coil until you press Update below.
                </p>
                <Button
                    variant={'secondary'}
                    disabled={uploading}
                    onClick={() => processIPC.send(coilIPC.commands.pickFirmwareFile, undefined)}
                >
                    Choose file...
                </Button>
                <div className={'tt-firmware-picked-file'}>
                    {this.state.firmwareFileName ?? 'No file selected'}
                </div>
                {uploading && <ProgressBar
                    className={'tt-firmware-progress'}
                    now={this.state.firmwareProgress < 0 ? 100 : this.state.firmwareProgress}
                    label={this.state.firmwareProgress < 0 ? undefined : `${this.state.firmwareProgress}%`}
                    animated
                    striped={this.state.firmwareProgress < 0}
                />}
            </Modal.Body>
            <Modal.Footer>
                <Button variant={'secondary'} onClick={close} disabled={uploading}>Cancel</Button>
                <Button
                    variant={'primary'}
                    disabled={uploading || !this.state.firmwareFileName}
                    onClick={() => processIPC.send(coilIPC.commands.confirmFirmwareUpload, undefined)}
                >
                    Update
                </Button>
            </Modal.Footer>
        </Modal>;
    }
}
