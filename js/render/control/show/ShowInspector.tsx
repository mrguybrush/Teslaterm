import React from "react";
import {Button} from "react-bootstrap";
import {Clipboard, Files, LayoutSplit, MusicNoteList, Trash} from "react-bootstrap-icons";
import {tr} from "../../../common/i18n";
import {baseValue, curveLimits, hasParameter, valueRange, withPoints} from "../../../common/ShowCurves";
import {MAX_TRANSPOSE} from "../../../common/ShowTranspose";
import {CurveParameter, MidiBlock, ShowBlock} from "../../../common/ShowTypes";
import {SimpleSlider} from "../sliders/SimpleSlider";
import {CurveNote} from "./CurveLine";
import {curveName, curveUnit, songName} from "./ShowFormat";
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
    // Not set as long as the file is not loaded
    editNotes?: () => any;
    copy: () => any;
    duplicate: () => any;
    remove: () => any;
}

/** The values of the selected block. */
export class ShowInspector extends React.Component<ShowInspectorProps> {
    public render() {
        const {block, canSplit, change, duplicate, maxBPS, maxOntime, move, power, remove, split} = this.props;
        const slider = (parameter: CurveParameter, foot?: string) => {
            const title = parameter === 'ontime' && block.type === 'midi' ?
                tr('Maximum ontime') : curveName(parameter);
            if (!hasParameter(block, parameter)) {
                return undefined;
            } else if (block.curves?.[parameter]) {
                return <CurveNote
                    block={block}
                    parameter={parameter}
                    title={title}
                    clear={() => change(withPoints(block, parameter, []))}
                />;
            }
            const factor = parameter === 'volume' ? 100 : 1;
            const [min, max] = curveLimits(parameter, maxOntime, maxBPS);
            return <SimpleSlider
                title={title}
                unit={curveUnit(parameter)}
                value={Math.round(baseValue(block, parameter) * factor)}
                min={min * factor}
                max={max * factor}
                setValue={(value) => change({[parameter]: value / factor} as Partial<ShowBlock>)}
                visuallyEnabled={true}
                disabled={false}
            >{foot}</SimpleSlider>;
        };
        const tooHigh = valueRange(block, 'ontime')[1] > maxOntime ?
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
                {block.type === 'midi' && <Button
                    size={'sm'}
                    variant={'secondary'}
                    disabled={!this.props.editNotes}
                    onClick={this.props.editNotes}
                ><MusicNoteList/> {tr('Edit notes')}</Button>}
                {block.type === 'midi' && <div className={'fx-show-group'} title={tr('Semitones, with Shift an octave')}>
                    <span style={{marginRight: 4}}>{tr('Transpose')}</span>
                    {this.transposeButton(block, -1)}
                    <b style={{minWidth: '2.4em', textAlign: 'center'}}>
                        {(block.transpose > 0 ? '+' : '') + (block.transpose ?? 0)}
                    </b>
                    {this.transposeButton(block, 1)}
                </div>}
                <div className={'fx-show-group'}>
                    {this.button(tr('Split at the playhead (S)'), <LayoutSplit/>, split, !canSplit)}
                    {this.button(tr('Copy (Ctrl+C)'), <Clipboard/>, this.props.copy)}
                    {this.button(tr('Duplicate (Ctrl+D)'), <Files/>, duplicate)}
                    {this.button(tr('Delete block (Del)'), <Trash/>, remove, false, ' danger')}
                </div>
            </div>
            <div className={'fx-show-values'}>
                {slider('ontime', note ?? (block.type === 'midi' ?
                    tr('The lowest note gets this, higher ones sounding with it get less.') : undefined))}
                {slider('bps')}
                {slider('volume')}
                {slider('burstOn')}
                {slider('burstOff')}
            </div>
        </section>;
    }

    private transposeButton(block: MidiBlock, direction: number) {
        const value = block.transpose ?? 0;
        return <Button
            size={'sm'}
            variant={'secondary'}
            aria-label={tr(direction > 0 ? 'Transpose up' : 'Transpose down')}
            disabled={value * direction >= MAX_TRANSPOSE}
            onClick={(ev: React.MouseEvent) => this.props.change({transpose: Math.max(-MAX_TRANSPOSE,
                Math.min(MAX_TRANSPOSE, value + direction * (ev.shiftKey ? 12 : 1)))} as Partial<ShowBlock>)}
        >{direction > 0 ? '+' : '−'}</Button>;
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
