import React from "react";
import {Form} from "react-bootstrap";
import {tr} from "../../../common/i18n";
import {TTComponent} from "../../TTComponent";
import {TabControlLevel} from "../SingleCoilTab";
import {SimpleSlider} from "./SimpleSlider";

export interface OntimeSliderProps {
    max: number;
    valueAbsolute: number;
    valueRelative: number;
    setValue: (val: number, relative: boolean) => any;
    relativeAllowed: boolean;
    // Gray out the slider, but do not actually stop the user from interacting. Indicates that changing the value
    // probably does not affect the coil right now, but might when the coil is turned on.
    visuallyEnabled: boolean;
    // Do not allow interaction with the slider; we don't have a connection to the UD3
    disabled: boolean;
    killed: boolean;
    controllingRelative: boolean;
    setControllingRelative: (val: boolean) => any;
    level: TabControlLevel;
}

export class OntimeSlider extends TTComponent<OntimeSliderProps, {}> {
    public render(): React.ReactNode {
        const {controllingRelative, level, valueAbsolute, valueRelative} = this.props;
        const isCentral = level.level === 'central-control';
        const relative = isCentral || (level.level === 'combined' && controllingRelative);
        return <SimpleSlider
            // The ranges are different, so nothing may be carried over from one to the other
            key={relative ? 'relative' : 'absolute'}
            safe={{locked: this.props.killed}}
            title={relative ? tr('Relative ontime') : tr('Ontime')}
            unit={relative ? '%' : 'µs'}
            min={0}
            max={relative ? 100 : this.props.max}
            value={relative ? valueRelative : valueAbsolute}
            setValue={(val) => this.props.setValue(val, relative)}
            visuallyEnabled={this.props.visuallyEnabled}
            disabled={this.props.disabled}
        >
            {isCentral ? tr('Scales the ontime of every coil') : <>
                <span className={'fx-num'} title={tr('What the coil is actually asked for')}>
                    {(valueAbsolute * valueRelative / 100).toFixed()} µs{' '}
                    {relative ?
                        tr('of {value} µs', {value: valueAbsolute}) :
                        tr('at {value} %', {value: valueRelative})}
                </span>
                {level.level === 'combined' && <Form.Check
                    type={'switch'}
                    id={'enable-relative-ontime'}
                    label={tr('Relative')}
                    disabled={!this.props.relativeAllowed}
                    checked={relative}
                    onChange={(e) => this.props.setControllingRelative(e.target.checked)}
                />}
            </>}
        </SimpleSlider>;
    }
}
