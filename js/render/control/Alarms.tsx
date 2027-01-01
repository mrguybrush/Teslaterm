import React from "react";
import {Button, Table} from "react-bootstrap";
import {UD3AlarmLevel} from "../../common/constants";
import {TextKey, tr} from "../../common/i18n";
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
                <Button variant={'secondary'} onClick={this.props.close}>{tr('Close')}</Button>
            </div>
        </>;
    }

    private makeTable() {
        return <Table>
            <thead>
            <tr>
                <th>{tr('Time')}</th>
                <th>{tr('Level')}</th>
                <th>{tr('Message')}</th>
                <th>{tr('Value')}</th>
            </tr>
            </thead>
            <tbody>
            {this.props.alarms.map((alarm, id) => this.makeRow(alarm, id))}
            </tbody>
        </Table>;
    }

    private makeRow(alarm: UD3Alarm, id: number) {
        let cssClass: string = '';
        let levelName: TextKey;
        switch (alarm.level) {
            case UD3AlarmLevel.info:
                levelName = 'Info|alarm';
                break;
            case UD3AlarmLevel.warn:
                levelName = 'Warning|alarm';
                cssClass = 'fx-level-warn';
                break;
            case UD3AlarmLevel.alarm:
                levelName = 'Alarm|alarm';
                cssClass = 'fx-level-alarm';
                break;
            case UD3AlarmLevel.critical:
                levelName = 'Critical|alarm';
                cssClass = 'fx-level-alarm';
                break;
        }
        return <tr key={id}>
            <td>{alarm.timestamp}</td>
            <td><span className={'fx-level ' + cssClass}>{tr(levelName)}</span></td>
            <td>{alarm.message}</td>
            <td>{alarm.value || ''}</td>
        </tr>;
    }
}
