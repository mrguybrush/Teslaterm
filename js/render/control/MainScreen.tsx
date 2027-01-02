import JSZip from "jszip";
import React from "react";
import {Button, Modal, Nav, Tab} from "react-bootstrap";
import {Grid1x2Fill} from "react-bootstrap-icons";
import {CoilID, coilSuffix} from "../../common/constants";
import {tr} from "../../common/i18n";
import {ConfirmReply, getToMainIPCPerCoil, IPC_CONSTANTS_TO_MAIN} from "../../common/IPCConstantsToMain";
import {
    ConfirmationRequest,
    ConnectionStatus,
    IPC_CONSTANTS_TO_RENDERER,
    IUD3State,
    UD3State,
} from "../../common/IPCConstantsToRenderer";
import {TTConfig} from "../../common/TTConfig";
import {SyncedUIConfig} from "../../common/UIConfig";
import {FileUploadIPC} from "../ipc/FileUpload";
import {processIPC} from "../ipc/IPCProvider";
import {ScreenWithDrop} from "../ScreenWithDrop";
import {CentralControlTab} from "./central/CentralControlTab";
import {getCoilPhase} from "./CoilPhase";
import {SingleCoilTab} from "./SingleCoilTab";
import {addToast, getToasts, makeToastRemover, ToastManager, ToastUpdater} from "./ToastManager";
import {ToastsProps} from "./Toasts";

export interface CoilState {
    connection: ConnectionStatus;
    id: CoilID;
    ud: IUD3State;
    name?: string;
}

interface MainScreenState {
    scriptPopup: ConfirmationRequest;
    scriptPopupShown: boolean;
    coilStates: Map<CoilID, CoilState>;
    toasts: ToastManager;
    tab: string;
}

export interface MainScreenProps {
    ttConfig: TTConfig;
    returnToConnect: () => any;
    coils: CoilID[];
    multicoil: boolean;
    config: SyncedUIConfig;
    setDarkMode: (newVal: boolean) => any;
}

export class MainScreen extends ScreenWithDrop<MainScreenProps, MainScreenState> {
    constructor(props: any) {
        super(props);
        this.state = {
            coilStates: new Map<CoilID, CoilState>(),
            scriptPopup: {confirmationID: 0, message: "", title: undefined},
            scriptPopupShown: false,
            tab: 'control',
            toasts: {allToasts: [], nextIndex: 0},
        };
    }

    public componentDidMount() {
        super.componentDidMount();
        this.addIPCListener(
            IPC_CONSTANTS_TO_RENDERER.script.requestConfirm,
            (req: ConfirmationRequest) => this.setState({scriptPopup: req, scriptPopupShown: true}),
        );
        this.addIPCListener(
            IPC_CONSTANTS_TO_RENDERER.updateConnectionState,
            ([coil, status]) => this.onConnectionChange(coil, {connection: status}),
        );
        this.addIPCListener(
            IPC_CONSTANTS_TO_RENDERER.menu.ud3State,
            ([coil, state]) => this.onConnectionChange(coil, {ud: state}),
        );
        this.addIPCListener(
            IPC_CONSTANTS_TO_RENDERER.udName,
            ([coil, name]) => this.onConnectionChange(coil, {name}),
        );
        this.addIPCListener(IPC_CONSTANTS_TO_RENDERER.openToastOn, ([toast, coil]) => {
            addToast(this.toastUpdater(), toast, coil);
        });

        window.addEventListener('keydown', this.onKillKey, true);
        processIPC.send(IPC_CONSTANTS_TO_MAIN.requestFullSync, undefined);
    }

    public componentWillUnmount() {
        super.componentWillUnmount();
        window.removeEventListener('keydown', this.onKillKey, true);
    }

    public render(): React.ReactNode {
        if (this.props.multicoil) {
            return this.renderMultiCoil();
        } else {
            return <div ref={this.mainDivRef} className={'tt-main-screen'}>
                {this.renderSingleTab(this.props.coils[0], 'combined')}
                {this.makeScriptPopup()}
            </div>;
        }
    }

    protected async onDrop(e: DragEvent) {
        const files: File[] = [];
        for (let i = 0; i < e.dataTransfer.files.length; ++i) {
            files.push(e.dataTransfer.files[i]);
        }
        await FileUploadIPC.uploadFiles(files);
    }

    // Listens in the capture phase so that it works no matter what has the focus - including the
    // terminal, which would otherwise swallow function keys - and always stops every coil.
    private readonly onKillKey = (ev: KeyboardEvent) => {
        if (ev.key === 'F9' || ev.key === 'Pause') {
            ev.preventDefault();
            ev.stopPropagation();
            processIPC.send(IPC_CONSTANTS_TO_MAIN.commands.setAllKillState, true);
        }
    };

    private renderMultiCoil() {
        return (
            <div ref={this.mainDivRef} className={'tt-main-screen'}>
                <Tab.Container
                    transition={false}
                    activeKey={this.state.tab}
                    onSelect={(tab) => this.setState({tab})}
                >
                    <div className={'fx-multi'}>
                        <div className={'fx-coil-tabs'}>
                            <Nav as={'nav'}>
                                <Nav.Link eventKey={'control'}><Grid1x2Fill/> {tr('All coils')}</Nav.Link>
                                {this.props.coils.map((coil) => this.renderTabTitle(coil))}
                            </Nav>
                            {this.makeCloseButton()}
                        </div>
                        <Tab.Content>
                            <Tab.Pane eventKey={'control'}>
                                <CentralControlTab
                                    tabActive={this.state.tab === 'control'}
                                    coils={this.props.coils.map((c) => this.getCoilStatus(c))}
                                    ttConfig={this.props.ttConfig}
                                    config={this.props.config}
                                    toasts={this.toastsForCoil()}
                                    setDarkMode={this.props.setDarkMode}
                                />
                            </Tab.Pane>
                            {this.props.coils.map((coil) => (
                                <Tab.Pane eventKey={'coil' + coilSuffix(coil)} key={coil}>
                                    {this.renderSingleTab(coil, 'single-coil')}
                                </Tab.Pane>
                            ))}
                        </Tab.Content>
                    </div>
                    {this.makeScriptPopup()}
                </Tab.Container>
            </div>
        );
    }

    private renderTabTitle(coil: CoilID) {
        const {connection, name, ud} = this.getCoilStatus(coil);
        const phase = getCoilPhase(connection, ud);
        return <Nav.Link eventKey={'coil' + coilSuffix(coil)} key={coil} title={phase.detail}>
            <span className={'fx-lamp ' + phase.key}/>
            {name || tr('Unknown UD3')}
            <small>{phase.word}</small>
        </Nav.Link>;
    }

    private onConnectionChange(coil: CoilID, newState: Partial<CoilState>) {
        this.setState((oldState) => {
            const oldCoilState = this.getCoilStatus(coil, oldState);
            const newStates = new Map<CoilID, CoilState>(oldState.coilStates);
            newStates.set(coil, {...oldCoilState, ...newState});
            return {coilStates: newStates};
        });
    }

    private makeCloseButton() {
        const anyConnected = !this.props.coils.every(
            (coil) => this.getCoilStatus(coil).connection === ConnectionStatus.IDLE,
        );
        if (anyConnected) {
            const disconnectCoil = (id: CoilID) => processIPC.send(getToMainIPCPerCoil(id).menu.disconnect, undefined);
            return <Button
                variant={"warning"}
                onClick={() => this.props.coils.forEach(disconnectCoil)}
            >{tr('Disconnect all')}</Button>;
        } else {
            return <Button variant={"warning"} onClick={this.props.returnToConnect}>{tr('Close')}</Button>;
        }
    }

    private getCoilStatus(coil: CoilID, state?: MainScreenState) {
        return (state || this.state).coilStates.get(coil) ||
            {connection: ConnectionStatus.IDLE, id: coil, ud: UD3State.DEFAULT_STATE};
    }

    private renderSingleTab(coil: CoilID, type: 'single-coil' | 'combined'): React.ReactNode {
        const coilStatus = this.getCoilStatus(coil);
        return <SingleCoilTab
            allowInteraction={coilStatus.connection === ConnectionStatus.CONNECTED}
            ttConfig={this.props.ttConfig}
            connectionStatus={coilStatus.connection}
            config={this.props.config}
            coil={coil}
            coilName={coilStatus.name}
            ud3State={coilStatus.ud}
            toasts={this.toastsForCoil(coil)}
            level={type}
            returnToConnect={this.props.returnToConnect}
            setDarkMode={this.props.setDarkMode}
        />;
    }

    private makeScriptPopup(): React.JSX.Element {
        const confirm = (ok: boolean) => {
            processIPC.send(
                IPC_CONSTANTS_TO_MAIN.script.confirmOrDeny,
                new ConfirmReply(ok, this.state.scriptPopup.confirmationID),
            );
            this.setState({scriptPopupShown: false});
        };
        return <Modal
            show={this.state.scriptPopupShown}
            onHide={() => confirm(false)}
        >
            {this.state.scriptPopup.title && <Modal.Header>
                <Modal.Title>{this.state.scriptPopup.title}</Modal.Title>
            </Modal.Header>}
            <Modal.Body>{this.state.scriptPopup.message}</Modal.Body>
            <Modal.Footer>
                <Button variant={'primary'} onClick={() => confirm(true)}>{tr('Confirm')}</Button>
                <Button variant={'secondary'} onClick={() => confirm(false)}>{tr('Abort script')}</Button>
            </Modal.Footer>
        </Modal>;
    }

    private toastUpdater(): ToastUpdater {
        return (update) => this.setState((state) => ({...state, toasts: update(state.toasts)}));
    }

    private toastsForCoil(coil?: CoilID): ToastsProps {
        return {
            closeToast: makeToastRemover(this.toastUpdater()),
            toasts: getToasts(this.state.toasts, (coil) => this.getCoilStatus(coil).name, coil),
        };
    }
}
