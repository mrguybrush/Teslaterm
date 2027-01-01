import React from "react";
import {Button, Dropdown, Form} from "react-bootstrap";
import {Grid3x3} from "react-bootstrap-icons";
import {tr} from "../../../common/i18n";
import {MAX_BPM, MIN_BPM, ShowTempo} from "../../../common/ShowTypes";
import {NumberField} from "../../ui/NumberField";

/** Distance of the lines in beats, or "bar". 0 is off. */
export type GridStep = number | 'bar';

export const GRID_STEPS: GridStep[] = [0, 'bar', 1, .5, .25];

export interface GridMenuProps {
    step: GridStep;
    tempo: ShowTempo;
    // Of the selected MIDI block
    songTempo?: ShowTempo;
    setStep: (step: GridStep) => any;
    setTempo: (tempo: ShowTempo) => any;
}

function stepName(step: GridStep) {
    switch (step) {
        case 0:
            return tr('Off|grid');
        case 'bar':
            return tr('Bars');
        case 1:
            return tr('Beats');
        default:
            return tr('1/{count} beat', {count: 1 / step});
    }
}

/** Switches the grid of the timeline and sets its tempo. */
export function GridMenu({setStep, setTempo, songTempo, step, tempo}: GridMenuProps) {
    return <Dropdown autoClose={'outside'}>
        <Dropdown.Toggle
            as={'button'}
            className={'fx-icon-btn small fx-show-files-toggle fx-show-ripple'}
            title={tr('Beat grid: blocks snap to bars and beats')}
            aria-label={tr('Beat grid')}
            aria-pressed={step !== 0}
        ><Grid3x3/></Dropdown.Toggle>
        <Dropdown.Menu popperConfig={{strategy: 'fixed'}} renderOnMount={true} className={'fx-show-grid-menu'}>
            <label>
                <span>{tr('Beat grid')}</span>
                <Form.Select
                    size={'sm'}
                    value={String(step)}
                    onChange={(ev) => setStep(GRID_STEPS.find((s) => String(s) === ev.target.value))}
                >
                    {GRID_STEPS.map((s) => <option key={s} value={String(s)}>{stepName(s)}</option>)}
                </Form.Select>
            </label>
            <label>
                <span>{tr('Tempo')}</span>
                <span>
                    <NumberField
                        label={tr('Tempo')}
                        value={Math.round(tempo.bpm * 100) / 100}
                        min={MIN_BPM}
                        max={MAX_BPM}
                        decimals={2}
                        disabled={false}
                        onCommit={(bpm) => setTempo({...tempo, bpm})}
                    /> BPM
                </span>
            </label>
            <Button
                size={'sm'}
                variant={'secondary'}
                disabled={!songTempo}
                title={songTempo ? undefined : tr('Select a MIDI block first')}
                onClick={() => setTempo(songTempo)}
            >{tr('Use tempo of the MIDI block')}</Button>
        </Dropdown.Menu>
    </Dropdown>;
}
