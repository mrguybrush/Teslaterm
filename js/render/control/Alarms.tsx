import React from "react";
import {Button, Table} from "react-bootstrap";
import {UD3AlarmLevel} from "../../common/constants";
import {UD3Alarm} from "../../common/IPCConstantsToRenderer";
import {TTComponent} from "../TTComponent";

export interface AlarmProps {
    alarms: UD3Alarm[];
    close: () => any;
}

export class Alarms extends TTComponent<AlarmProps, {}> {
    public render() {
        return <>
            <div className={'tt-modal-scrollable'}>
                {this.makeTable()}
            </div>
            <div className={'fx-dialog-actions'}>
                <span className={'fx-top-spacer'}/>
                <Button variant={'secondary'} onClick={this.props.close}>Close</Button>
            </div>
        </>;
    }

    private makeTable() {
        return <Table>
            <thead>
            <tr>
                <th>Time</th>
                <th>Level</th>
                <th>Message</th>
                <th>Value</th>
            </tr>
            </thead>
            <tbody>
            {this.props.alarms.map((alarm, id) => this.makeRow(alarm, id))}
            </tbody>
        </Table>;
    }

    private makeRow(alarm: UD3Alarm, id: number) {
        let cssClass: string = '';
        let levelName: string;
        switch (alarm.level) {
            case UD3AlarmLevel.info:
                levelName = 'info';
                break;
            case UD3AlarmLevel.warn:
                levelName = 'warn';
                cssClass = 'fx-level-warn';
                break;
            case UD3AlarmLevel.alarm:
                levelName = 'alarm';
                cssClass = 'fx-level-alarm';
                break;
            case UD3AlarmLevel.critical:
                levelName = 'critical';
                cssClass = 'fx-level-alarm';
                break;
        }
        return <tr key={id}>
            <td>{alarm.timestamp}</td>
            <td><span className={'fx-level ' + cssClass}>{levelName}</span></td>
            <td>{alarm.message}</td>
            <td>{alarm.value || ''}</td>
        </tr>;
    }
}
