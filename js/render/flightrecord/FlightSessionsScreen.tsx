import React from "react";
import {Button, Form, Modal, Table} from "react-bootstrap";
import {PencilSquare} from "react-bootstrap-icons";
import {FlightSessionInfo} from "../../common/FlightRecorderTypes";
import {tr} from "../../common/i18n";
import {IPC_CONSTANTS_TO_MAIN} from "../../common/IPCConstantsToMain";
import {IPC_CONSTANTS_TO_RENDERER} from "../../common/IPCConstantsToRenderer";
import {FRDisplayData} from "../connect/ConnectScreen";
import {processIPC} from "../ipc/IPCProvider";
import {TTComponent} from "../TTComponent";

export interface FlightSessionsScreenProps {
    close: () => any;
    openRecording: (data: FRDisplayData) => any;
}

interface FlightSessionsScreenState {
    sessions: FlightSessionInfo[];
    pendingDelete?: FlightSessionInfo;
    renamingFilename?: string;
    renameDraft: string;
}

function formatDuration(durationMs: number): string {
    const totalSeconds = Math.max(0, Math.round(durationMs / 1000));
    const minutes = Math.floor(totalSeconds / 60);
    const seconds = totalSeconds % 60;
    return minutes + ':' + seconds.toString().padStart(2, '0');
}

function formatDate(iso: string): string {
    return new Date(iso).toLocaleString();
}

export class FlightSessionsScreen extends TTComponent<FlightSessionsScreenProps, FlightSessionsScreenState> {
    constructor(props: FlightSessionsScreenProps) {
        super(props);
        this.state = {renameDraft: '', sessions: []};
    }

    public componentDidMount() {
        this.addIPCListener(
            IPC_CONSTANTS_TO_RENDERER.flightRecorder.sessionList,
            (sessions) => this.setState({sessions}),
        );
        this.requestSessions();
    }

    public render(): React.ReactNode {
        return <div className={'fx-page'}>
            <header className={'fx-page-head'}>
                <h1>{tr('Flight sessions')}</h1>
                <span className={'fx-top-spacer'}/>
                <Button variant={'secondary'} onClick={this.props.close}>{tr('Close')}</Button>
            </header>
            <main className={'fx-card fx-page-list'}>{this.makeTable()}</main>
            {this.makeDeleteModal()}
        </div>;
    }

    private requestSessions() {
        processIPC.send(IPC_CONSTANTS_TO_MAIN.flightRecorder.requestSessionList, undefined);
    }

    private makeTable() {
        if (this.state.sessions.length === 0) {
            return <div className={'fx-empty'}>
                <b>{tr('No recorded sessions yet')}</b>
                {tr('Press Record at the top of the control screen to start one.')}
            </div>;
        }
        return <Table hover>
            <thead>
            <tr>
                <th>{tr('Name')}</th>
                <th>{tr('Start')}</th>
                <th>{tr('Coil')}</th>
                <th>{tr('Duration')}</th>
                <th/>
            </tr>
            </thead>
            <tbody>
            {this.state.sessions.map((session) => this.makeRow(session))}
            </tbody>
        </Table>;
    }

    private makeRow(session: FlightSessionInfo) {
        // The whole row opens the session; the buttons (and the name cell, while renaming) sit
        // inside it, so they have to stop the click from reaching the row too - otherwise Export,
        // Delete or starting a rename would also open the session.
        const stop = (handler: () => void) => (ev: React.MouseEvent) => {
            ev.stopPropagation();
            handler();
        };
        const renaming = this.state.renamingFilename === session.filename;
        return <tr
            key={session.filename}
            onClick={() => this.viewSession(session)}
            style={{cursor: 'pointer'}}
        >
            <td
                className={'tt-flight-sessions-rename-icon-cell'}
                onClick={renaming ? stop(() => {}) : stop(() => this.startRename(session))}
            >
                {renaming
                    ? <Form.Control
                        size={'sm'}
                        autoFocus={true}
                        value={this.state.renameDraft}
                        onChange={(ev) => this.setState({renameDraft: ev.target.value})}
                        onBlur={() => this.commitRename(session.filename)}
                        onKeyDown={(ev) => {
                            if (ev.key === 'Enter') {
                                this.commitRename(session.filename);
                            } else if (ev.key === 'Escape') {
                                this.setState({renamingFilename: undefined});
                            }
                        }}
                    />
                    : <span title={tr('Click to rename')}>
                        {session.name || <em className={'tt-flight-sessions-unnamed'}>{tr('Unnamed')}</em>}{' '}
                        <PencilSquare className={'tt-flight-sessions-rename-icon'}/>
                    </span>}
            </td>
            <td>{formatDate(session.startIso)}</td>
            <td>{session.coilName || tr('Coil {id}', {id: session.coil})}</td>
            <td>{formatDuration(session.durationMs)}</td>
            <td className={'fx-row-actions'}>
                <Button size={'sm'} variant={'primary'} onClick={stop(() => this.viewSession(session))}>
                    {tr('View')}
                </Button>
                <Button size={'sm'} variant={'secondary'} onClick={stop(() => this.exportSession(session))}>
                    {tr('Export')}
                </Button>
                <Button size={'sm'} variant={'outline-danger'} onClick={stop(() => this.setState({pendingDelete: session}))}>
                    {tr('Delete')}
                </Button>
            </td>
        </tr>;
    }

    private startRename(session: FlightSessionInfo) {
        this.setState({renameDraft: session.name || '', renamingFilename: session.filename});
    }

    private commitRename(filename: string) {
        // A blur right after Enter's own commit (or after Escape) would otherwise fire a second,
        // redundant rename - only actually commit while still in renaming mode for this row.
        if (this.state.renamingFilename !== filename) {
            return;
        }
        processIPC.send(
            IPC_CONSTANTS_TO_MAIN.flightRecorder.renameSession,
            {filename, name: this.state.renameDraft},
        );
        this.setState({renamingFilename: undefined});
    }

    private viewSession(session: FlightSessionInfo) {
        processIPC.once(IPC_CONSTANTS_TO_RENDERER.flightRecorder.fullList, (data) => {
            this.props.openRecording(data);
        });
        processIPC.send(IPC_CONSTANTS_TO_MAIN.flightRecorder.openSession, session.filename);
    }

    private exportSession(session: FlightSessionInfo) {
        processIPC.send(IPC_CONSTANTS_TO_MAIN.flightRecorder.exportSession, session.filename);
    }

    private makeDeleteModal() {
        const cancel = () => this.setState({pendingDelete: undefined});
        const confirmDelete = () => {
            processIPC.send(IPC_CONSTANTS_TO_MAIN.flightRecorder.deleteSession, this.state.pendingDelete.filename);
            this.setState({pendingDelete: undefined});
        };
        return <Modal show={this.state.pendingDelete !== undefined} onHide={cancel} centered>
            <Modal.Header>
                <Modal.Title>{tr('Delete session')}</Modal.Title>
            </Modal.Header>
            <Modal.Body>
                {tr('This flight recording will be permanently deleted.')}
            </Modal.Body>
            <Modal.Footer>
                <Button variant="secondary" onClick={cancel}>{tr('Cancel')}</Button>
                <Button variant="danger" onClick={confirmDelete}>{tr('Delete')}</Button>
            </Modal.Footer>
        </Modal>;
    }
}
