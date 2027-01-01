import React from 'react';
import {tr} from "../../../common/i18n";
import {TTComponent} from "../../TTComponent";
import {fillStyle} from "../../ui/fill";
import {NumberField} from "../../ui/NumberField";
import {SafeRange} from "./SafeRange";

interface SimpleSliderPropsBase {
    min: number;
    max: number;
    value: number;
    setValue: (val: number) => any;
    // Whether a change has an effect right now. Greys the slider out, but it stays usable: the value
    // is still set and applies once the coil is switched on.
    visuallyEnabled: boolean;
    disabled: boolean;
}

export interface SimpleSliderPropsFixedTitle extends SimpleSliderPropsBase {
    title: string;
}

export interface SimpleSliderProps extends SimpleSliderPropsBase {
    title: string;
    unit: string;
    // Makes raising the value by accident impossible, see SafeRange. Then this tells if it may not rise at all.
    safe?: { locked: boolean };
    children?: React.ReactNode;
}

/** Slider without an editable number, for things that are not coil parameters (playback position, ...). */
export class SimpleSliderFixedTitle extends TTComponent<SimpleSliderPropsFixedTitle, {}> {
    public render(): React.ReactNode {
        return <label className={'fx-plain-slider'}>
            <span className={'fx-num'}>{this.props.title}</span>
            <input
                className={'fx-range'}
                type={'range'}
                min={this.props.min}
                max={this.props.max}
                value={this.props.value}
                style={fillStyle(this.props.value, this.props.min, this.props.max)}
                onChange={(e) => this.props.setValue(e.target.valueAsNumber)}
                disabled={this.props.disabled}
            />
        </label>;
    }
}

export class SimpleSlider extends TTComponent<SimpleSliderProps, {}> {
    public render(): React.ReactNode {
        const {disabled, max, min, setValue, title, unit, value, visuallyEnabled} = this.props;
        return <div className={'fx-param' + (visuallyEnabled ? '' : ' idle')}>
            <div className={'fx-param-head'}>
                <span className={'fx-param-name'}>{title}</span>
                <NumberField label={title} value={value} min={min} max={max} disabled={disabled} onCommit={setValue}/>
                <span className={'fx-param-unit'}>{unit}</span>
            </div>
            {this.props.safe ? <SafeRange
                label={tr('{name} slider', {name: title})}
                min={min}
                max={max}
                value={value}
                setValue={setValue}
                visuallyEnabled={visuallyEnabled}
                disabled={disabled}
                locked={this.props.safe.locked}
            /> : <input
                className={visuallyEnabled ? 'tt-slider' : 'tt-slider-gray'}
                type={'range'}
                aria-label={tr('{name} slider', {name: title})}
                min={min}
                max={max}
                value={value}
                style={fillStyle(value, min, max)}
                onChange={(e) => setValue(e.target.valueAsNumber)}
                disabled={disabled}
            />}
            {this.props.children && <div className={'fx-param-foot'}>{this.props.children}</div>}
        </div>;
    }
}
