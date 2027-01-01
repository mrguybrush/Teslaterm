import React from "react";
import {Trash} from "react-bootstrap-icons";
import {tr} from "../../common/i18n";
import {CoilParameters, Look, lookFor, Reference, references, withReference} from "./Calibration";
import {MusicVoices} from "./MusicVoices";

interface CalibrationPanelProps {
    music: MusicVoices;
}

// The draft is what the user has set but not saved yet, shown instead of the interpolated look
export class CalibrationPanel extends React.Component<CalibrationPanelProps, { draft?: Look }> {
    private timer?: number;
    private lastParameters = '';

    constructor(props: CalibrationPanelProps) {
        super(props);
        this.state = {};
    }

    public componentDidMount() {
        this.lastParameters = JSON.stringify(this.props.music.parameters);
        this.timer = window.setInterval(() => {
            const parameters = JSON.stringify(this.props.music.parameters);
            if (parameters !== this.lastParameters) {
                this.lastParameters = parameters;
                // Made for other settings
                this.setDraft(undefined);
            }
        }, 200);
    }

    public componentWillUnmount() {
        window.clearInterval(this.timer);
        this.props.music.draft = undefined;
    }

    public render() {
        const parameters = this.props.music.parameters;
        const look = this.state.draft ?? lookFor(parameters, references.value);
        const slider = (label: string, key: keyof Look, max: number, factor: number, unit: string) => <label>
            <span>{label}<b>{Math.round(look[key] * factor)} {unit}</b></span>
            <input
                type={'range'}
                min={0}
                max={max}
                value={Math.round(look[key] * factor)}
                onChange={(ev) => this.setDraft({...look, [key]: Number(ev.target.value) / factor})}
            />
        </label>;
        return <div className={'fx-calibration'} onDoubleClick={(ev) => ev.stopPropagation()}>
            <h2>{tr('Match to the real coil')}</h2>
            <p>{describe(parameters)}</p>
            {slider(tr('Spark length'), 'length', 300, 100, '%')}
            {slider(tr('Branching'), 'branches', 250, 100, '%')}
            {slider(tr('Brightness'), 'brightness', 200, 100, '%')}
            {slider(tr('Ground strikes per minute'), 'impacts', 120, 1, '')}
            <div>
                <button type={'button'} onClick={() => this.save(parameters, look)}>{tr('Save reference')}</button>
                <button type={'button'} disabled={!this.state.draft} onClick={() => this.setDraft(undefined)}>
                    {tr('Discard')}
                </button>
            </div>
            <h2>{tr('References ({count})', {count: references.value.length})}</h2>
            <ul>{references.value.map((reference, i) => this.makeReference(reference, i))}</ul>
        </div>;
    }

    private makeReference({parameters, look}: Reference, index: number) {
        return <li key={index}>
            <span>
                {describe(parameters)}
                <small>
                    {Math.round(look.length * 100)} % · {Math.round(look.branches * 100)} % ·{' '}
                    {Math.round(look.brightness * 100)} % · {Math.round(look.impacts)}/min
                </small>
            </span>
            <button
                type={'button'}
                title={tr('Delete reference')}
                aria-label={tr('Delete reference')}
                onClick={() => {
                    references.set(references.value.filter((_, i) => i !== index));
                    this.forceUpdate();
                }}
            ><Trash/></button>
        </li>;
    }

    private setDraft(draft?: Look) {
        this.props.music.draft = draft;
        this.setState({draft});
    }

    private save(parameters: CoilParameters, look: Look) {
        references.set(withReference(references.value, {look, parameters}));
        this.setDraft(undefined);
    }
}

function describe({ontime, bps, burstOn, burstOff, volume, power}: CoilParameters) {
    const parts = [ontime === undefined ? tr('No coil') : `${Math.round(ontime)} µs`];
    if (ontime !== undefined) {
        parts.push(`${Math.round(bps)} BPS`);
        if (burstOn > 0 && burstOff > 0) {
            parts.push(`Burst ${Math.round(burstOn)}/${Math.round(burstOff)} ms`);
        }
        if (volume < 1) {
            parts.push(`${tr('Volume')} ${Math.round(volume * 100)} %`);
        }
    }
    if (power !== 1) {
        parts.push(`${tr('Power')} ${Math.round(power * 100)} %`);
    }
    return parts.join(' · ');
}
