import React from "react";
import {Button, Nav, Tab} from "react-bootstrap";
import {FRDisplayEventType, ParsedEvent} from "../../common/FlightRecorderTypes";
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
                    <h1>Flight recording</h1>
                    <Nav variant={'tabs'}>
                        <Nav.Link eventKey={'telemetry'}>Telemetry</Nav.Link>
                        <Nav.Link eventKey={'list'}>Event list</Nav.Link>
                    </Nav>
                    <span className={'fx-top-spacer'}/>
                    <Button variant={'secondary'} onClick={this.props.close}>Close</Button>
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
