import React from 'react';
import {tr} from "../../../common/i18n";
import {MediaState} from '../../../common/IPCConstantsToRenderer';
import {MediaFileType, PlayerActivity} from '../../../common/MediaTypes';
import {TTComponent} from "../../TTComponent";

const TYPE_NAMES = new Map([
    [MediaFileType.midi, 'MIDI'],
    [MediaFileType.sid_dmp, 'SID-DMP'],
    [MediaFileType.sid_emulated, 'SID'],
]);

export class MediaProgress extends TTComponent<MediaState, {}> {
    render(): React.ReactNode {
        if (this.props.type === MediaFileType.none) {
            return <div className={'tt-media-progress'}>{tr('Telemetry')}</div>;
        }
        const playing = this.props.state === PlayerActivity.playing;
        // An emulated SID has no known length
        const showProgress = playing && this.props.type !== MediaFileType.sid_emulated;
        return <div className={'tt-media-progress'}>
            <span>{TYPE_NAMES.get(this.props.type)}</span>
            <b title={this.props.title}>{this.props.title}</b>
            <span>{playing ? tr('Playing') : tr('Stopped')}</span>
            {showProgress && <>
                <span className={'fx-media-bar'}><i style={{width: `${this.props.progress}%`}}/></span>
                <span className={'fx-num'}>{this.props.progress} %</span>
            </>}
        </div>;
    }
}
