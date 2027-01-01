import React from "react";
import {Form} from "react-bootstrap";
import {CONNECTION_TYPE_DESCS, UD3ConnectionType} from "../../common/constants";
import {tr} from "../../common/i18n";
import {IPC_CONSTANTS_TO_MAIN} from "../../common/IPCConstantsToMain";
import {
    AvailableSerialPort,
    IPC_CONSTANTS_TO_RENDERER,
    IUDPConnectionSuggestion,
} from "../../common/IPCConstantsToRenderer";
import {AdvancedOptions} from "../../common/Options";
import {processIPC} from "../ipc/IPCProvider";
import {TTComponent} from "../TTComponent";
import {AdvancedOptionsForm} from "./AdvancedOptionsForm";
import {ConnectedDevices, DeviceInfo} from "./ConnectedDevices";
import {ConnectMidiSelect} from "./ConnectMidiSelect";
import {areOptionsValid, MergedConnectionOptions, toSingleOptions} from "./ConnectScreen";
import {FormHelper} from "./FormHelper";

export interface ConnectFormProps {
    currentOptions: MergedConnectionOptions;
    currentAdvancedOptions: AdvancedOptions;
    setOptions: (newOptions: Partial<MergedConnectionOptions>) => any;
    setAdvancedOptions: (newOptions: Partial<AdvancedOptions>) => any;
    connecting: boolean;
    onConnect: () => any;
}

enum ShownPopup {
    none,
    serial,
    udp,
}

interface ConnectFormState {
    availableSerialPorts: AvailableSerialPort[];
    udpSuggestions: IUDPConnectionSuggestion[];
    shownPopup: ShownPopup;
}

export class ConnectForm extends TTComponent<ConnectFormProps, ConnectFormState> {
    private static abort() {
        // TODO
        //  processIPC.send(IPC_CONSTANTS_TO_MAIN.menu.connectButton, undefined);
    }

    private readonly firstFieldRef: React.RefObject<HTMLInputElement> = React.createRef();
    private readonly helper: FormHelper;
    private suggestionTimer: NodeJS.Timeout;

    constructor(props: ConnectFormProps) {
        super(props);
        this.state = {
            availableSerialPorts: [],
            shownPopup: ShownPopup.none,
            udpSuggestions: [],
        };
        this.connect = this.connect.bind(this);
        this.helper = new FormHelper(this, 'connect');
    }

    public componentDidMount() {
        this.addIPCListener(
            IPC_CONSTANTS_TO_RENDERER.connect.setUDPSuggestions,
            (suggestion: IUDPConnectionSuggestion[]) => this.setState({udpSuggestions: suggestion}),
        );
        this.addIPCListener(
            IPC_CONSTANTS_TO_RENDERER.connect.setSerialSuggestions,
            (ports: AvailableSerialPort[]) => this.setState({availableSerialPorts: ports}),
        );
        const requestSuggestions = () => processIPC.send(IPC_CONSTANTS_TO_MAIN.connect.requestSuggestions, undefined);
        this.suggestionTimer = setInterval(requestSuggestions, 10000);
        requestSuggestions();
        if (this.firstFieldRef.current) {
            this.firstFieldRef.current.focus();
        }
    }

    public componentWillUnmount() {
        super.componentWillUnmount();
        clearInterval(this.suggestionTimer);
    }

    public render() {
        const {connecting, currentAdvancedOptions, currentOptions} = this.props;
        const {currentType} = currentOptions;
        const isUDP = currentType === UD3ConnectionType.udp_min;
        // "Simulated" isn't a real connection type a user picks here - it's only ever reached
        // through the dedicated "Start simulation" testing action in Settings.
        const types = [...CONNECTION_TYPE_DESCS.keys()].filter((type) => type !== UD3ConnectionType.simulated);
        return <Form className={'fx-connect-form'} onSubmit={e => e.preventDefault()}>
            <section className={'fx-card'}>
                <div className={'fx-seg'} role={'group'} aria-label={tr('Connection type')}>
                    {types.map((type) => <button
                        type={'button'}
                        key={type}
                        aria-pressed={type === currentType}
                        disabled={connecting}
                        onClick={() => this.props.setOptions({currentType: type})}
                    >{tr(CONNECTION_TYPE_DESCS.get(type))}</button>)}
                </div>
                {isUDP ? this.makeUDPOptions() : this.makeSerialOptions()}
                <button
                    className={'fx-connect-button'}
                    onClick={connecting ? ConnectForm.abort : this.connect}
                    type={'submit'}
                    disabled={!connecting && !areOptionsValid(currentOptions)}
                >{connecting ? tr('Abort connection') : tr('Connect')}</button>
                <ConnectMidiSelect enabled={currentAdvancedOptions.enableMIDIInput}/>
            </section>
            <section className={'fx-card'}>
                <AdvancedOptionsForm
                    currentOptions={currentAdvancedOptions}
                    setOptions={this.props.setAdvancedOptions}
                    connecting={connecting}
                    showMixer={false}
                />
            </section>
            {this.makeConnectedSerialPopup()}
            {this.makeConnectedUDPPopup()}
        </Form>;
    }

    private makeSerialOptions(): React.ReactNode {
        const {setOptions} = this.props;
        const options = this.props.currentOptions;
        const browse = () => this.setState({shownPopup: ShownPopup.serial});
        return <>
            {options.autoconnect ? <>
                {this.helper.makeRow(tr('Device'), <div className={'fx-form-device'}>
                    <Form.Control
                        value={options.autoVendorID}
                        onChange={(ev) => setOptions({autoVendorID: ev.target.value})}
                        disabled={this.props.connecting}
                        aria-label={tr('Vendor')}
                        title={tr('USB vendor ID')}
                        placeholder={tr('Vendor')}
                    />
                    <Form.Control
                        value={options.autoProductID}
                        onChange={(ev) => setOptions({autoProductID: ev.target.value})}
                        disabled={this.props.connecting}
                        aria-label={tr('Product')}
                        title={tr('USB product ID')}
                        placeholder={tr('Product')}
                    />
                    {this.helper.makeBrowseButton(browse)}
                </div>)}
            </> : this.helper.makeDeviceField(
                tr('Port'),
                options.serialPort,
                (serialPort) => setOptions({serialPort}),
                this.state.availableSerialPorts.map((port) => port.path),
                browse,
                this.firstFieldRef,
            )}
            {this.helper.makeIntField(tr('Baudrate'), options.baudrate, (baudrate) => setOptions({baudrate}))}
            {this.helper.makeSwitch(
                tr('Find by vendor and product'), options.autoconnect, (autoconnect) => setOptions({autoconnect}),
            )}
        </>;
    }

    private makeUDPOptions(): React.ReactNode {
        const {setOptions} = this.props;
        const options = this.props.currentOptions;
        const browse = () => this.setState({shownPopup: ShownPopup.udp});
        return <>
            {options.useDesc ? this.helper.makeDeviceField(
                tr('UD3 name'),
                options.remoteDesc,
                (remoteDesc) => setOptions({remoteDesc}),
                this.state.udpSuggestions.map((s) => s.desc).filter((desc) => desc),
                browse,
                this.firstFieldRef,
            ) : this.helper.makeDeviceField(
                tr('Remote IP'),
                options.remoteIP,
                (remoteIP) => setOptions({remoteIP}),
                this.state.udpSuggestions.map((s) => s.remoteIP),
                browse,
                this.firstFieldRef,
            )}
            {this.helper.makeIntField(tr('Remote port'), options.udpMinPort, (udpMinPort) => setOptions({udpMinPort}))}
            {this.helper.makeSwitch(tr('Find by name'), options.useDesc, (useDesc) => setOptions({useDesc}))}
        </>;
    }

    private connect() {
        this.props.onConnect();
        processIPC.send(
            IPC_CONSTANTS_TO_MAIN.connect.connect,
            {...toSingleOptions(this.props.currentOptions), advanced: this.props.currentAdvancedOptions},
        );
    }

    private makeConnectedSerialPopup() {
        const rows: DeviceInfo[] = this.state.availableSerialPorts.map((port) => ({
            columns: [port.path, port.manufacturer, port.vendorID, port.productID],
            select: () => this.props.setOptions({
                autoProductID: port.productID,
                autoVendorID: port.vendorID,
                serialPort: port.path,
            }),
        }));
        return <ConnectedDevices
            columnTitles={[tr('Port'), tr('Manufacturer'), tr('Vendor ID'), tr('Product ID')]}
            rows={rows}
            shown={this.state.shownPopup === ShownPopup.serial}
            close={() => this.setState({shownPopup: ShownPopup.none})}
            key={'serial-suggestions'}
        />;
    }

    private makeConnectedUDPPopup() {
        const rows: DeviceInfo[] = this.state.udpSuggestions.map((suggestion) => ({
            columns: [suggestion.desc, suggestion.remoteIP],
            select: () => this.props.setOptions({remoteDesc: suggestion.desc, remoteIP: suggestion.remoteIP}),
        }));
        return <ConnectedDevices
            columnTitles={[tr('Description'), tr('Remote address')]}
            rows={rows}
            shown={this.state.shownPopup === ShownPopup.udp}
            close={() => this.setState({shownPopup: ShownPopup.none})}
            key={'udp-suggestions'}
        />;
    }
}
