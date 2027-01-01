import React from "react";
import {Button} from "react-bootstrap";
import {tr} from "../../../../common/i18n";
import {IPC_CONSTANTS_TO_MAIN} from "../../../../common/IPCConstantsToMain";
import {SongListData} from "../../../../common/IPCConstantsToRenderer";
import {processIPC} from "../../../ipc/IPCProvider";
import {TTComponent} from "../../../TTComponent";

export class Playlist extends TTComponent<SongListData, {}> {
    public render() {
        return <ol className={'fx-songs'}>
            {this.props.songs.map((song, i) => this.makeSongRow(song, i))}
        </ol>;
    }

    private makeSongRow(name: string, index: number) {
        const selected = index === this.props.current;
        return <li key={index} aria-current={selected}>
            <span>{name}</span>
            <Button
                size={'sm'}
                variant={'secondary'}
                onClick={() => processIPC.send(IPC_CONSTANTS_TO_MAIN.centralTab.setPlaylistIndex, index)}
                disabled={selected}
            >{selected ? tr('Loaded') : tr('Load')}</Button>
        </li>;
    }
}
