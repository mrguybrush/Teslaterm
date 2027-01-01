import {Button, Form} from "react-bootstrap";
import {tr} from "../../../../common/i18n";
import {TTComponent} from "../../../TTComponent";
import {fillStyle} from "../../../ui/fill";

export interface InstrumentChoice {
    currentChoice: number;
    setValue: (val: number) => any;
    available: string[];
}

export enum MuteState {
    unavailable,
    muted,
    audible,
}

export interface MixerColumnProps {
    title: string;
    setValue: (val: number) => any;
    value: number;
    program?: InstrumentChoice;
    mute: MuteState;
    setMute: (state: MuteState) => any;
    muteSuffix?: string;
    disabled: boolean;
}

export class MixerColumn extends TTComponent<MixerColumnProps, {}> {
    public render() {
        return <div className={'fx-strip'}>
                <div className={'fx-strip-value'}>{this.props.disabled ? '–' : this.props.value}</div>
                <input
                    className={'fx-fader'}
                    aria-label={tr('{name} volume', {name: this.props.title})}
                    style={fillStyle(this.props.value, 0, 100)}
                    type={'range'}
                    min={0}
                    max={100}
                    value={this.props.value}
                    onChange={(e) => this.props.setValue(e.target.valueAsNumber)}
                    disabled={this.props.disabled}
                />

                <div className={'fx-strip-title'} title={this.props.title}>{this.props.title}</div>
                {this.renderMuteButton()}
                {this.renderProgramSelector()}
        </div>;
    }

    private renderProgramSelector() {
        const programChoice = this.props.program;
        if (programChoice) {
            const known = programChoice.available[programChoice.currentChoice] !== undefined;
            return <Form.Select
                size={'sm'}
                aria-label={tr('{name} instrument', {name: this.props.title})}
                value={programChoice.currentChoice}
                onChange={(ev) => programChoice.setValue(Number(ev.target.value))}
            >
                {!known && <option value={programChoice.currentChoice}>
                    {tr('Unknown ({id})', {id: programChoice.currentChoice})}
                </option>}
                {programChoice.available.map((name, id) => <option value={id} key={id}>{name}</option>)}
            </Form.Select>;
        } else {
            return <></>;
        }
    }

    private renderMuteButton() {
        switch (this.props.mute) {
            case MuteState.unavailable:
                return <></>;
            case MuteState.muted:
                return <Button
                    onClick={() => this.props.setMute(MuteState.audible)}
                    variant={'warning'}
                    size={'sm'}
                    aria-pressed={true}
                    disabled={this.props.disabled}
                >{tr('Unmute')}{this.props.muteSuffix || ''}</Button>;
            case MuteState.audible:
                return <Button
                    onClick={() => this.props.setMute(MuteState.muted)}
                    variant={'secondary'}
                    size={'sm'}
                    disabled={this.props.disabled}
                >
                    {tr('Mute')}{this.props.muteSuffix || ''}
                </Button>;
        }
    }
}
