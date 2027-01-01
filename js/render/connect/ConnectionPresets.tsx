import {Button, Form} from "react-bootstrap";
import {Collection, Trash} from "react-bootstrap-icons";
import {CONNECTION_TYPE_DESCS, UD3ConnectionType} from "../../common/constants";
import {tr} from "../../common/i18n";
import {IPC_CONSTANTS_TO_MAIN} from "../../common/IPCConstantsToMain";
import {ConnectionPreset} from "../../common/IPCConstantsToRenderer";
import {AdvancedOptions} from "../../common/Options";
import {processIPC} from "../ipc/IPCProvider";
import {TTComponent} from "../TTComponent";
import {areOptionsValid, MergedConnectionOptions, toSingleOptions} from "./ConnectScreen";
import {MulticonnectPopup} from "./MulticonnectPopup";

export interface PresetsProps {
    mainOptions: MergedConnectionOptions;
    setMainOptions: (opts: Partial<MergedConnectionOptions>) => any;
    mainAdvanced: AdvancedOptions;
    setMainAdvanced: (opts: Partial<AdvancedOptions>) => any;
    connecting: boolean;
    presets: ConnectionPreset[];
    onConnect: () => any;
}

interface PresetsState {
    newEntryName: string;
    inMulticonnect: boolean;
}

export class ConnectionPresets extends TTComponent<PresetsProps, PresetsState> {
    public static makeTooltip(preset: ConnectionPreset) {
        const lines = [`${tr('Type')}: ${tr(CONNECTION_TYPE_DESCS.get(preset.options.connectionType))}`];
        switch (preset.options.connectionType) {
            case UD3ConnectionType.serial_min:
            case UD3ConnectionType.serial_plain:
                if (preset.options.options.serialPort) {
                    lines.push(`${tr('Port')}: ${preset.options.options.serialPort}`);
                } else {
                    lines.push(`${tr('Vendor ID')}: ${preset.options.options.autoVendorID}`);
                    lines.push(`${tr('Product ID')}: ${preset.options.options.autoProductID}`);
                }
                lines.push(`${tr('Baudrate')}: ${preset.options.options.baudrate}`);
                break;
            case UD3ConnectionType.udp_min:
                lines.push(`${tr('Remote IP')}: ${preset.options.options.remoteIP}`);
                lines.push(`${tr('Remote port')}: ${preset.options.options.udpMinPort}`);
                break;
        }
        return lines.join('\n');
    }

    constructor(props: PresetsProps) {
        super(props);
        this.state = {
            inMulticonnect: false,
            newEntryName: '',
        };
    }

    public render() {
        const {presets} = this.props;
        return <section className={'fx-card fx-presets'} aria-label={tr('Saved coils')}>
            <header>
                <h2>{tr('Saved coils')}</h2>
                <Button
                    size={'sm'}
                    variant={'secondary'}
                    title={tr('Connect to several saved coils at once')}
                    onClick={() => this.setState({inMulticonnect: true})}
                    disabled={presets.length === 0}
                >
                    <Collection/> {tr('Show mode')}
                </Button>
            </header>
            {presets.length === 0 ?
                <p className={'fx-muted'}>
                    {tr('Save the connection on the left under a name to have it here with one click. Show mode connects several saved coils at once.')}
                </p> :
                <ul>{presets.map((preset) => this.makePresetEntry(preset))}</ul>}
            {this.makeNewEntryField()}
            <MulticonnectPopup
                presets={presets}
                visible={this.state.inMulticonnect}
                close={() => this.setState({inMulticonnect: false})}
                advanced={this.props.mainAdvanced}
                setAdvanced={this.props.setMainAdvanced}
            />
        </section>;
    }

    private makePresetEntry(preset: ConnectionPreset) {
        const {connecting} = this.props;
        const load = () => {
            this.props.setMainOptions({
                currentType: preset.options.connectionType,
                ...preset.options.options,
            });
            this.props.setMainAdvanced(preset.options.advanced);
        };
        const connect = () => {
            load();
            this.props.onConnect();
            processIPC.send(IPC_CONSTANTS_TO_MAIN.connect.connect, preset.options);
        };
        const deletePreset = () => {
            const newPresets = this.props.presets.filter((cp) => cp !== preset);
            processIPC.send(IPC_CONSTANTS_TO_MAIN.connect.setPresets, newPresets);
        };
        return <li title={ConnectionPresets.makeTooltip(preset)} key={preset.name}>
            <div>
                <b>{preset.name}</b>
                <span className={'fx-muted'}>{tr(CONNECTION_TYPE_DESCS.get(preset.options.connectionType))}</span>
            </div>
            <Button size={'sm'} disabled={connecting} onClick={connect}>{tr('Connect')}</Button>
            <Button size={'sm'} variant={'secondary'} disabled={connecting} onClick={load}>{tr('Load')}</Button>
            <button
                type={'button'}
                className={'fx-icon-btn small danger'}
                title={tr('Delete {name}', {name: preset.name})}
                aria-label={tr('Delete {name}', {name: preset.name})}
                disabled={connecting}
                onClick={deletePreset}
            ><Trash/></button>
        </li>;
    }

    private makeNewEntryField() {
        const realName = this.state.newEntryName.trim();
        const canAdd = realName.length > 0 &&
            this.props.presets.filter(preset => preset.name === realName).length === 0 &&
            areOptionsValid(this.props.mainOptions);
        return <Form className={'fx-form-device'} onSubmit={e => e.preventDefault()}>
            <Form.Control
                value={this.state.newEntryName}
                disabled={this.props.connecting}
                aria-label={tr('Name for the current connection')}
                placeholder={tr('Name for this connection')}
                onChange={(s) => this.setState({newEntryName: s.target.value})}
            />
            <Button
                variant={'secondary'}
                disabled={this.props.connecting || !canAdd}
                onClick={() => this.addNewPreset()}
                type={'submit'}
            >{tr('Save')}</Button>
        </Form>;
    }

    private addNewPreset() {
        const newPreset: ConnectionPreset = {
            name: this.state.newEntryName.trim(),
            options: {
                ...toSingleOptions(this.props.mainOptions),
                advanced: this.props.mainAdvanced,
            },
        };
        processIPC.send(IPC_CONSTANTS_TO_MAIN.connect.setPresets, [...this.props.presets, newPreset]);
        this.setState({newEntryName: ''});
    }
}
