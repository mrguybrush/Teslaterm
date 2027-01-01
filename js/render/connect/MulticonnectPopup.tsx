import {Button, Form, Modal} from "react-bootstrap";
import {tr} from "../../common/i18n";
import {IPC_CONSTANTS_TO_MAIN} from "../../common/IPCConstantsToMain";
import {ConnectionPreset} from "../../common/IPCConstantsToRenderer";
import {AdvancedOptions} from "../../common/Options";
import {processIPC} from "../ipc/IPCProvider";
import {TTComponent} from "../TTComponent";
import {AdvancedOptionsForm} from "./AdvancedOptionsForm";
import {ConnectionPresets} from "./ConnectionPresets";

export interface MulticonnectProps {
    presets: ConnectionPreset[];
    visible: boolean;
    close: () => any;
    advanced: AdvancedOptions;
    setAdvanced: (newCfg: Partial<AdvancedOptions>) => any;
}

interface MulticonnectState {
    selected: boolean[];
}

export class MulticonnectPopup extends TTComponent<MulticonnectProps, MulticonnectState> {
    constructor(props) {
        super(props);
        this.state = {
            selected: [],
        };
    }

    public render() {
        const close = () => {
            this.setState({selected: []});
            this.props.close();
        };
        const numSelected = this.getSelectedOptions().length;
        return <Modal show={this.props.visible} onHide={close} size={'lg'} centered>
            <Modal.Header><Modal.Title>{tr('Show mode: connect several coils')}</Modal.Title></Modal.Header>
            <Modal.Body className={'fx-multiconnect'}>
                <div>
                    <h3>{tr('Coils')}</h3>
                    {this.props.presets.map((preset, i) => <Form.Check
                        type={'checkbox'}
                        key={preset.name}
                        id={`multiconnect-${i}`}
                        onChange={(ev) => this.setSelected(i, ev.target.checked)}
                        checked={this.isSelected(i)}
                        label={preset.name}
                        title={ConnectionPresets.makeTooltip(preset)}
                    />)}
                </div>
                <div>
                    <h3>{tr('Options')}</h3>
                    <AdvancedOptionsForm
                        currentOptions={this.props.advanced}
                        setOptions={this.props.setAdvanced}
                        connecting={false}
                        keyPrefix={'multiconnect-advanced'}
                        showMidiSelect={false}
                        showMixer={true}
                    />
                </div>
            </Modal.Body>
            <Modal.Footer>
                <Button variant={'secondary'} onClick={close}>{tr('Cancel')}</Button>
                <Button onClick={() => this.connect()} disabled={numSelected < 1}>
                    {numSelected > 1 ? tr('Connect {count} coils', {count: numSelected}) : tr('Connect')}
                </Button>
            </Modal.Footer>
        </Modal>;
    }

    private isSelected(id: number): boolean {
        return this.state.selected[id] === true;
    }

    private setSelected(id: number, checked: boolean) {
        this.setState((oldState) => {
            const newSelected = [...oldState.selected];
            while (newSelected.length <= id) {
                newSelected.push(false);
            }
            newSelected[id] = checked;
            return {selected: newSelected};
        });
    }

    private connect() {
        processIPC.send(IPC_CONSTANTS_TO_MAIN.connect.multiconnect, {
            advanced: this.props.advanced,
            ud3Options: this.getSelectedOptions(),
        });
    }

    private getSelectedOptions() {
        return this.props.presets.filter((_, i) => this.isSelected(i))
            .map((preset) => preset.options);
    }
}
