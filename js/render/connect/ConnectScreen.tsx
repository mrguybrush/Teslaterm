import React from "react";
import {Button, Toast, ToastContainer} from "react-bootstrap";
import {CollectionPlay, Gear} from "react-bootstrap-icons";
import {UD3ConnectionType} from "../../common/constants";
import {InitialFRState, ParsedEvent} from "../../common/FlightRecorderTypes";
import {tr} from "../../common/i18n";
import {IPC_CONSTANTS_TO_MAIN} from "../../common/IPCConstantsToMain";
import {IPC_CONSTANTS_TO_RENDERER} from "../../common/IPCConstantsToRenderer";
import {AdvancedOptions} from "../../common/Options";
import {
    SerialConnectionOptions,
    UD3ConnectionOptions,
    UDPConnectionOptions,
} from "../../common/SingleConnectionOptions";
import {processIPC} from "../ipc/IPCProvider";
import {ThemeToggle} from "../control/menu/Menu";
import {ScreenWithDrop} from "../ScreenWithDrop";
import {VisualizerButton} from "../visualizer/VisualizerButton";
import {CoilPortrait} from "./CoilPortrait";
import {ConnectForm} from "./ConnectForm";
import {ConnectionPresets} from "./ConnectionPresets";
import {AppSettings, SettingsDialog} from "./SettingsDialog";

export interface MergedConnectionOptions extends SerialConnectionOptions, UDPConnectionOptions {
    currentType: UD3ConnectionType;
}

export function areOptionsValid(options: MergedConnectionOptions): boolean {
    const isNonEmpty = (toCheck: string) => toCheck.trim().length > 0;
    switch (options.currentType) {
        case UD3ConnectionType.udp_min:
            return isNonEmpty(options.remoteIP) && options.udpMinPort > 0;
        case UD3ConnectionType.serial_min:
        case UD3ConnectionType.serial_plain:
            if (options.autoconnect) {
                return isNonEmpty(options.autoVendorID) && isNonEmpty(options.autoProductID);
            } else {
                return isNonEmpty(options.serialPort);
            }
    }
}

export function toSingleOptions(merged: MergedConnectionOptions): UD3ConnectionOptions {
    switch (merged.currentType) {
        case UD3ConnectionType.udp_min:
            return {
                connectionType: merged.currentType,
                options: {
                    remoteDesc: merged.remoteDesc,
                    remoteIP: merged.remoteIP,
                    udpMinPort: merged.udpMinPort,
                    useDesc: merged.useDesc,
                },
            };
        case UD3ConnectionType.serial_min:
        case UD3ConnectionType.serial_plain:
            return {
                connectionType: merged.currentType,
                options: {
                    autoProductID: merged.autoProductID,
                    autoVendorID: merged.autoVendorID,
                    autoconnect: merged.autoconnect,
                    baudrate: merged.baudrate,
                    serialPort: merged.serialPort,
                },
            };
    }
}

interface ConnectScreenState {
    error: string;
    showingError: boolean;

    currentOptions: MergedConnectionOptions;
    currentAdvancedOptions: AdvancedOptions;

    showingSettings: boolean;
    // Shortly after pressing Connect; only affects the picture
    excited: boolean;
}

export interface FRDisplayData {
    events: ParsedEvent[];
    initial: InitialFRState;
    // Present only for sessions that were recorded with the webcam enabled.
    videoPath?: string;
    videoStartEpochMs?: number;
}

export interface ConnectScreenProps extends AppSettings {
    connecting: boolean;
    openFlightRecording: (data: FRDisplayData) => any;
    openFlightSessions: () => any;
}

export class ConnectScreen extends ScreenWithDrop<ConnectScreenProps, ConnectScreenState> {
    private excitedTimeout: ReturnType<typeof setTimeout>;

    constructor(props: ConnectScreenProps) {
        super(props);
        const connectOptions = this.props.config.lastConnectOptions;
        this.state = {
            currentAdvancedOptions: this.props.config.advancedOptions,
            currentOptions: {
                currentType: connectOptions.type,
                ...connectOptions.udpOptions,
                ...connectOptions.serialOptions,
            },
            error: '',
            excited: false,
            showingError: false,
            showingSettings: false,
        };
    }

    public componentWillUnmount() {
        super.componentWillUnmount();
        clearTimeout(this.excitedTimeout);
    }

    public render(): React.ReactNode {
        const setOptions = (opts: Partial<MergedConnectionOptions>) => this.setState(
            (oldState) => ({currentOptions: {...oldState.currentOptions, ...opts}}),
        );
        const setAdvancedOptions = (opts: Partial<AdvancedOptions>) => this.setState(
            (oldState) => ({currentAdvancedOptions: {...oldState.currentAdvancedOptions, ...opts}}),
        );
        const onConnect = () => this.excite();
        return <div className={'fx-connect'} ref={this.mainDivRef}>
            <div className={'fx-connect-hero'}>
                <CoilPortrait excited={this.state.excited || this.props.connecting}/>
                <div className={'fx-wordmark'}>TeslaTerm <span>Flux</span></div>
            </div>
            <main className={'fx-connect-main'}>
                <header className={'fx-connect-head'}>
                    <h1>{tr('Connect to a coil')}</h1>
                    <Button variant={'secondary'} onClick={this.props.openFlightSessions}>
                        <CollectionPlay/> {tr('Flight sessions')}
                    </Button>
                    <Button variant={'secondary'} onClick={() => this.setState({showingSettings: true})}>
                        <Gear/> {tr('Settings')}
                    </Button>
                    <VisualizerButton/>
                    <ThemeToggle darkMode={this.props.config.darkMode} setDarkMode={this.props.setDarkMode}/>
                </header>
                <div className={'fx-connect-columns'}>
                    <ConnectForm
                        currentOptions={this.state.currentOptions}
                        currentAdvancedOptions={this.state.currentAdvancedOptions}
                        setOptions={setOptions}
                        setAdvancedOptions={setAdvancedOptions}
                        connecting={this.props.connecting}
                        onConnect={onConnect}
                    />
                    <ConnectionPresets
                        mainAdvanced={this.state.currentAdvancedOptions}
                        setMainAdvanced={setAdvancedOptions}
                        mainOptions={this.state.currentOptions}
                        setMainOptions={setOptions}
                        connecting={this.props.connecting}
                        presets={this.props.config.connectionPresets}
                        onConnect={onConnect}
                    />
                </div>
            </main>
            {this.makeToast()}
            <SettingsDialog
                {...this.props}
                shown={this.state.showingSettings}
                close={() => this.setState({showingSettings: false})}
            />
        </div>;
    }

    private excite() {
        clearTimeout(this.excitedTimeout);
        this.setState({excited: true});
        this.excitedTimeout = setTimeout(() => this.setState({excited: false}), 4000);
    }

    protected async onDrop(e: DragEvent) {
        const files = e.dataTransfer.files;
        if (files.length !== 1 || !files[0].name.endsWith('.zip')) {
            return;
        }
        const data = await files[0].arrayBuffer();
        processIPC.once(IPC_CONSTANTS_TO_RENDERER.flightRecorder.fullList, (frData) => {
            this.props.openFlightRecording(frData);
        });
        processIPC.send(IPC_CONSTANTS_TO_MAIN.loadFlightRecording, [...new Uint8Array(data)]);
    }

    private makeToast() {
        return <ToastContainer position={'bottom-end'}>
            <Toast
                show={this.state.showingError}
                onClose={() => this.setState({showingError: false})}
                bg={'danger'}
            >
                <Toast.Header>{tr('Failed to connect')}</Toast.Header>
                <Toast.Body>{this.state.error}</Toast.Body>
            </Toast>
        </ToastContainer>;
    }
}
