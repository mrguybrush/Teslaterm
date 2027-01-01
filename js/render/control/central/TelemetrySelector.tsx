import {Button, Form, Modal} from "react-bootstrap";
import {tr} from "../../../common/i18n";
import {IPC_CONSTANTS_TO_MAIN} from "../../../common/IPCConstantsToMain";
import {processIPC} from "../../ipc/IPCProvider";
import {TTComponent} from "../../TTComponent";

export interface TelemetrySelectorProps {
    shown: boolean;
    availableNames: string[];
    // Already on screen, so these start out ticked
    currentNames: string[];
    close: () => any;
}

interface TelemetrySelectorState {
    // Unset until something is changed
    selected?: string[];
}

export class TelemetrySelector extends TTComponent<TelemetrySelectorProps, TelemetrySelectorState> {
    constructor(props) {
        super(props);
        this.state = {};
    }

    public render() {
        // TODO manual order specification?
        const selected = this.getSelected();
        return (
            <Modal show={this.props.shown} onHide={() => this.close()} centered>
                <Modal.Header><Modal.Title>{tr('Telemetry on the overview')}</Modal.Title></Modal.Header>
                <Modal.Body className={'fx-check-grid'}>
                    {this.props.availableNames.length === 0 && tr('The coils have not reported any telemetry yet.')}
                    {this.props.availableNames.map((name) => <Form.Check
                        type={'checkbox'}
                        key={name}
                        id={'telemetry-' + name}
                        onChange={(ev) => this.setState({
                            selected: ev.target.checked ? [...selected, name] : selected.filter((n) => n !== name),
                        })}
                        checked={selected.includes(name)}
                        label={name}
                    />)}
                </Modal.Body>
                <Modal.Footer>
                    <Button variant={'secondary'} onClick={() => this.close()}>{tr('Cancel')}</Button>
                    <Button onClick={() => this.setAndClose()}>{tr('Show selected')}</Button>
                </Modal.Footer>
            </Modal>
        );
    }

    private getSelected() {
        return this.state.selected || this.props.currentNames;
    }

    private setAndClose() {
        const selected = this.getSelected();
        processIPC.send(
            IPC_CONSTANTS_TO_MAIN.centralTab.setCentralTelemetry,
            this.props.availableNames.filter((name) => selected.includes(name)),
        );
        this.close();
    }

    private close() {
        this.setState({selected: undefined});
        this.props.close();
    }
}
