import React from "react";
import {Files, LayoutSplit, Trash} from "react-bootstrap-icons";
import {tr} from "../../../common/i18n";
import {MAX_BURST_MS, MIN_BPS, ShowBlock} from "../../../common/ShowTypes";
import {SimpleSlider} from "../sliders/SimpleSlider";
import {songName} from "./ShowTimeline";
import {TimeField} from "./TimeField";

export interface ShowInspectorProps {
    block: ShowBlock;
    maxOntime: number;
    // Of the whole track, see ShowTrack
    power: number;
    maxBPS: number;
    canSplit: boolean;
    move: (start: number) => any;
    change: (changes: Partial<ShowBlock>) => any;
    split: () => any;
    duplicate: () => any;
    remove: () => any;
}

/** The values of the selected block. */
export class ShowInspector extends React.Component<ShowInspectorProps> {
    public render() {
        const {block, canSplit, change, duplicate, maxBPS, maxOntime, move, power, remove, split} = this.props;
        const slider = (
            title: string, unit: string, value: number, min: number, max: number,
            changes: (newValue: number) => Partial<ShowBlock>, foot?: string,
        ) => <SimpleSlider
            title={title}
            unit={unit}
            value={value}
            min={min}
            max={max}
            setValue={(newValue) => change(changes(newValue))}
            visuallyEnabled={true}
            disabled={false}
        >{foot}</SimpleSlider>;
        const tooHigh = block.ontime > maxOntime ?
            tr('This coil allows no more than {max} µs.', {max: maxOntime}) : undefined;
        const note = tooHigh ?? (power !== 1 ? tr('{ontime} µs at {power} % power', {
            ontime: Math.round(Math.min(maxOntime, block.ontime * power)), power: Math.round(power * 100),
        }) : undefined);
        return <section className={'fx-show-inspector'} aria-label={tr('Selected block')}>
            <div className={'fx-show-inspector-head'}>
                <b className={block.type}>{
                    block.type === 'midi' ? songName(block.filename) : tr('Normal operation')
                }</b>
                <TimeField label={tr('Start')} value={block.start} onCommit={move}/>
                <TimeField
                    label={tr('Length')}
                    value={block.duration}
                    onCommit={(duration) => change({duration})}
                />
                {block.type === 'midi' && <TimeField
                    label={tr('From position')}
                    value={block.offset}
                    onCommit={(offset) => change({offset})}
                />}
                <div className={'fx-show-group'}>
                    {this.button(tr('Split at the playhead (S)'), <LayoutSplit/>, split, !canSplit)}
                    {this.button(tr('Duplicate (Ctrl+D)'), <Files/>, duplicate)}
                    {this.button(tr('Delete block (Del)'), <Trash/>, remove, false, ' danger')}
                </div>
            </div>
            <div className={'fx-show-values'}>
                {block.type === 'midi' ?
                    slider(
                        tr('Maximum ontime'), 'µs', block.ontime, 0, maxOntime, (ontime) => ({ontime}),
                        note ?? tr('The lowest note gets this, higher ones sounding with it get less.'),
                    ) :
                    slider(tr('Ontime'), 'µs', block.ontime, 0, maxOntime, (ontime) => ({ontime}), note)}
                {block.type === 'normal' && slider(
                    tr('Frequency'), 'BPS', block.bps, MIN_BPS, maxBPS, (bps) => ({bps}),
                )}
                {slider(
                    tr('Volume'), '%', Math.round(block.volume * 100), 0, 100, (volume) => ({volume: volume / 100}),
                )}
                {block.type === 'normal' && slider(
                    tr('Burst on'), 'ms', block.burstOn, 0, MAX_BURST_MS, (burstOn) => ({burstOn}),
                )}
                {block.type === 'normal' && slider(
                    tr('Burst off'), 'ms', block.burstOff, 0, MAX_BURST_MS, (burstOff) => ({burstOff}),
                )}
            </div>
        </section>;
    }

    private button(title: string, icon: React.ReactNode, onClick: () => any, disabled = false, extraClass = '') {
        return <button
            type={'button'}
            className={'fx-icon-btn small' + extraClass}
            title={title}
            aria-label={title}
            disabled={disabled}
            onClick={onClick}
        >{icon}</button>;
    }
}
