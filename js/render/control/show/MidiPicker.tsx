import React from "react";
import {Button, Form, Modal} from "react-bootstrap";
import {FolderPlus} from "react-bootstrap-icons";
import {tr} from "../../../common/i18n";
import {IPC_CONSTANTS_TO_MAIN} from "../../../common/IPCConstantsToMain";
import {MidiLibraryEntry} from "../../../common/MidiPlaylistTypes";
import {processIPC} from "../../ipc/IPCProvider";
import {formatTime, songName} from "./ShowTimeline";

export interface MidiPickerProps {
    library: MidiLibraryEntry[];
    pick: (entry: MidiLibraryEntry) => any;
    close: () => any;
}

/** Lets the user choose a file from the MIDI archive, or import new ones into it. */
export class MidiPicker extends React.Component<MidiPickerProps, { filter: string }> {
    constructor(props: MidiPickerProps) {
        super(props);
        this.state = {filter: ''};
    }

    public render() {
        const {library} = this.props;
        const filter = this.state.filter.trim().toLowerCase();
        const matches = library.filter(({filename}) => filename.toLowerCase().includes(filter));
        return <Modal show={true} scrollable={true} onHide={this.props.close}>
            <Modal.Header closeLabel={tr('Close')} closeButton>
                <Modal.Title>{tr('Insert MIDI file')}</Modal.Title>
            </Modal.Header>
            <Modal.Body>
                {library.length > 0 && <Form.Control
                    autoFocus={true}
                    placeholder={tr('Search')}
                    aria-label={tr('Search')}
                    value={this.state.filter}
                    onChange={(ev) => this.setState({filter: ev.target.value})}
                />}
                <div className={'fx-show-files'}>
                    {matches.map((entry) => <button
                        type={'button'}
                        key={entry.filename}
                        onClick={() => this.props.pick(entry)}
                    >
                        <span>{songName(entry.filename)}</span>
                        <small>{formatTime(entry.durationSeconds, 0)}</small>
                    </button>)}
                    {library.length === 0 && <p>{tr('No MIDI files imported yet.')}</p>}
                    {library.length > 0 && matches.length === 0 && <p>{tr('No file has this name.')}</p>}
                </div>
            </Modal.Body>
            <Modal.Footer>
                <Button
                    variant={library.length > 0 ? 'secondary' : 'primary'}
                    onClick={() => processIPC.send(IPC_CONSTANTS_TO_MAIN.midiPlaylist.requestImport, undefined)}
                >
                    <FolderPlus/> {tr('Import MIDI files...')}
                </Button>
            </Modal.Footer>
        </Modal>;
    }
}
