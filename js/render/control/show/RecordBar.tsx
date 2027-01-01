import React from "react";
import {Form} from "react-bootstrap";
import {X} from "react-bootstrap-icons";
import {CoilID} from "../../../common/constants";
import {tr} from "../../../common/i18n";
import {NumberField} from "../../ui/NumberField";
import {RecordButton} from "../../ui/RecordButton";
import {MidiSourceSelect} from "../MidiSourceSelect";

export interface RecordSettings {
    bpm: number;
    metronome: boolean;
}

export interface RecordBarProps {
    coil: CoilID;
    settings: RecordSettings;
    recording: boolean;
    // 1 to 4 while counting in
    countIn?: number;
    message?: string;
    change: (settings: RecordSettings) => any;
    toggle: () => any;
    close: () => any;
}

/** Everything needed to play a new MIDI file and put it into the show. */
export function RecordBar(props: RecordBarProps) {
    const {change, coil, countIn, message, recording, settings} = props;
    const status = (() => {
        if (countIn !== undefined) {
            return tr('Count-in...');
        } else if (recording) {
            return tr('Recording - play now');
        } else {
            return message ?? tr(
                'Play on a MIDI keyboard or the keys of this PC. Starts at the playhead and is only heard here.',
            );
        }
    })();
    return <section className={'fx-show-record'} aria-label={tr('Record MIDI')}>
        <RecordButton id={'show-record'} active={recording} onClick={props.toggle}>
            {recording ? tr('Stop & insert') : tr('Start recording')}
        </RecordButton>
        {countIn !== undefined && <b className={'fx-show-count-in'}>{countIn}</b>}
        {!recording && <>
            <MidiSourceSelect label={tr('MIDI input')} coil={coil}/>
            <label className={'fx-show-time-field'}>
                {tr('Tempo')}
                <NumberField
                    label={tr('Tempo')}
                    value={settings.bpm}
                    min={20}
                    max={300}
                    disabled={false}
                    onCommit={(bpm) => change({...settings, bpm})}
                />
                BPM
            </label>
            <Form.Check
                type={'switch'}
                id={'show-record-metronome'}
                label={tr('Metronome')}
                checked={settings.metronome}
                onChange={(ev) => change({...settings, metronome: ev.target.checked})}
            />
            <button
                type={'button'}
                className={'fx-icon-btn small'}
                title={tr('Close')}
                aria-label={tr('Close')}
                onClick={props.close}
            ><X/></button>
        </>}
        <p role={'status'}>{status}</p>
    </section>;
}
