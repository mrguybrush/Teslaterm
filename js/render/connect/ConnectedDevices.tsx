import {Button, Modal, Table} from "react-bootstrap";
import {tr} from "../../common/i18n";
import {TTComponent} from "../TTComponent";

export interface DeviceInfo {
    columns: string[];
    select: () => any;
}

export interface ConnectedDevicesProps {
    columnTitles: string[];
    rows: DeviceInfo[];

    shown: boolean;

    close: () => any;
}

export class ConnectedDevices extends TTComponent<ConnectedDevicesProps, {}> {
    public render() {
        const {columnTitles, rows} = this.props;
        return <Modal show={this.props.shown} onHide={this.props.close} size={'lg'} centered>
            <Modal.Header closeLabel={tr('Close')} closeButton>
                <Modal.Title>{tr('Connected devices')}</Modal.Title>
            </Modal.Header>
            <Modal.Body>
                {rows.length === 0 ?
                    <p className={'fx-muted'}>{tr('No device found. The list refreshes every ten seconds.')}</p> :
                    <Table hover>
                        <thead><tr>
                            {columnTitles.map((title) => <th key={title}>{title}</th>)}
                            <th/>
                        </tr></thead>
                        <tbody>{rows.map((row, i) => <tr key={i}>
                            {row.columns.map((text, column) => <td key={column}>{text}</td>)}
                            <td style={{textAlign: 'right'}}><Button size={'sm'} onClick={() => {
                                row.select();
                                this.props.close();
                            }}>{tr('Select')}</Button></td>
                        </tr>)}</tbody>
                    </Table>}
            </Modal.Body>
        </Modal>;
    }
}
