import React from "react";
import {Button, Nav, Tab} from "react-bootstrap";
import {FRDisplayEventType, ParsedEvent} from "../../common/FlightRecorderTypes";
import {tr} from "../../common/i18n";
import {FRDisplayData} from "../connect/ConnectScreen";
import {TTComponent} from "../TTComponent";
import {EventListTab} from "./EventListTab";
import {TelemetryTab} from "./TelemetryTab";

export interface FRScreenProps {
    events: FRDisplayData;
    voltagePhases: number;
    close: () => any;
}

interface FRScreenState {
    eventsForList: ParsedEvent[];
}

export class FlightRecordingScreen extends TTComponent<FRScreenProps, FRScreenState> {
    constructor(props) {
        super(props);
        this.state = {
            eventsForList: this.props.events.events.filter((event) => event.type !== FRDisplayEventType.telemetry),
        };
    }

    public render() {
        return <div className={'fx-page'}>
            <Tab.Container transition={false} defaultActiveKey={'telemetry'}>
                <header className={'fx-page-head'}>
                    <h1>{tr('Flight recording')}</h1>
                    <Nav variant={'tabs'}>
                        <Nav.Link eventKey={'telemetry'}>{tr('Telemetry')}</Nav.Link>
                        <Nav.Link eventKey={'list'}>{tr('Event list')}</Nav.Link>
                    </Nav>
                    <span className={'fx-top-spacer'}/>
                    <Button variant={'secondary'} onClick={this.props.close}>{tr('Close')}</Button>
                </header>
                <Tab.Content>
                    <Tab.Pane eventKey={'telemetry'}>
                        <TelemetryTab events={this.props.events} voltagePhases={this.props.voltagePhases}/>
                    </Tab.Pane>
                    <Tab.Pane eventKey={'list'}>
                        <EventListTab events={this.state.eventsForList}/>
                    </Tab.Pane>
                </Tab.Content>
            </Tab.Container>
        </div>;
    }
}
