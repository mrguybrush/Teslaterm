import React from "react";
import {Button, Form, Modal} from "react-bootstrap";
import {tr} from "../../common/i18n";
import {CoilSynth} from "../audio/CoilSynth";
import {SOUND_PRESETS, SoundSettings, soundSettings} from "../audio/SoundSettings";

/** Sliders for the sound of the coil on this PC, with a few notes to listen to. */
export class SoundDialog extends React.Component<{ close: () => any }> {
    private synth?: CoilSynth;
    private timers: number[] = [];

    public componentWillUnmount() {
        this.timers.forEach((timer) => window.clearTimeout(timer));
        this.synth?.stopAll();
    }

    public render() {
        const settings = soundSettings.value;
        const slider = (label: string, key: keyof SoundSettings, min: number, max: number, step: number) => <div
            className={'d-flex align-items-center gap-2'}
        >
            <span style={{width: '11em'}}>{label}</span>
            <Form.Range
                aria-label={label}
                min={min}
                max={max}
                step={step}
                value={settings[key]}
                onChange={(ev) => this.set({...settings, [key]: Number(ev.target.value)})}
            />
            <span style={{width: '4em', textAlign: 'right'}}>{Number(settings[key].toFixed(2))}</span>
        </div>;
        return <Modal show={true} onHide={this.props.close}>
            <Modal.Header closeLabel={tr('Close')} closeButton>
                <Modal.Title>{tr('Sound on this PC')}</Modal.Title>
            </Modal.Header>
            <Modal.Body>
                {slider(tr('Volume'), 'volume', 0, 2, .05)}
                {slider(tr('Bass'), 'bass', -18, 12, 1)}
                {slider(tr('Low cut (Hz)'), 'lowCut', 30, 500, 10)}
                {slider(tr('Presence'), 'presence', -9, 12, 1)}
                {slider(tr('Brightness (Hz)'), 'treble', 2000, 20000, 500)}
                {slider(tr('Hiss'), 'hiss', 0, 2.5, .05)}
                {slider(tr('Hiss length'), 'hissMs', .1, 2, .05)}
                {slider(tr('Metallic ringing'), 'ring', 0, 1, .01)}
                {slider(tr('Growl'), 'growl', 0, .5, .01)}
                {slider(tr('Spark length'), 'sparkLength', .02, .4, .01)}
                {slider(tr('Hardness'), 'drive', 1, 8, .5)}
                {slider(tr('Unevenness'), 'variation', 0, .6, .01)}
            </Modal.Body>
            <Modal.Footer>
                <Button variant={'secondary'} onClick={() => this.set({...SOUND_PRESETS.classic})}>
                    {tr('Classic')}
                </Button>
                <Button variant={'secondary'} onClick={() => this.set({...SOUND_PRESETS.recording})}>
                    {tr('Like the recording')}
                </Button>
                <Button onClick={() => this.listen()}>{tr('Listen')}</Button>
            </Modal.Footer>
        </Modal>;
    }

    private set(settings: SoundSettings) {
        soundSettings.set(settings);
        this.forceUpdate();
    }

    private listen() {
        this.synth = this.synth ?? new CoilSynth();
        this.timers.forEach((timer) => window.clearTimeout(timer));
        this.synth.stopAll();
        this.timers = [55, 60, 64, 67, 69].flatMap((note, i) => [
            window.setTimeout(() => this.synth.noteOn('test', note), i * 420),
            window.setTimeout(() => this.synth.noteOff('test'), i * 420 + 330),
        ]);
    }
}
