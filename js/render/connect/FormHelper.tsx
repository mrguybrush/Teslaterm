import React from "react";
import {Button, Form} from "react-bootstrap";
import {tr} from "../../common/i18n";
import {TTComponent} from "../TTComponent";

export interface FormPropsBase {
    connecting: boolean;
}

/** Builds the label/field rows shared by the connection form and its options. */
export class FormHelper {
    private readonly component: TTComponent<FormPropsBase, any>;
    private readonly prefix: string;

    constructor(component: TTComponent<FormPropsBase, any>, prefix: string) {
        this.component = component;
        this.prefix = prefix;
    }

    public makeSwitch(
        label: string, enabled: boolean, set: (val: boolean) => any, hint?: React.ReactNode,
        ref?: React.RefObject<HTMLInputElement>,
    ) {
        const id = this.idFor(label);
        return <div className={'fx-form-switch'} key={label}>
            <Form.Check
                type={'switch'}
                id={id}
                label={label}
                checked={enabled}
                onChange={ev => set(ev.target.checked)}
                disabled={this.component.props.connecting}
                ref={ref}
            />
            {hint && <p className={'fx-form-hint'}>{hint}</p>}
        </div>;
    }

    public makeString(
        label: string, current: string, set: (val: string) => any, type: string = 'text',
    ) {
        return this.makeRow(label, <Form.Control
            id={this.idFor(label)}
            type={type}
            value={current}
            onChange={ev => set(ev.target.value)}
            disabled={this.component.props.connecting}
        />);
    }

    public makeIntField(label: string, current: number, set: (val: number) => any): React.JSX.Element {
        return this.makeString(
            label, Number.isFinite(current) ? current.toString() : '', val => set(Number.parseInt(val, 10)), 'number',
        );
    }

    /** Text field with suggestions, and a button next to it for picking from what is connected. */
    public makeDeviceField(
        label: string,
        current: string,
        set: (newVal: string) => any,
        suggestions: string[],
        browse: () => any,
        ref?: React.RefObject<HTMLInputElement>,
    ): React.JSX.Element {
        const id = this.idFor(label);
        return this.makeRow(label, <div className={'fx-form-device'}>
            <Form.Control
                id={id}
                type={'text'}
                value={current}
                onChange={(ev) => set(ev.target.value)}
                list={id + '-suggestions'}
                ref={ref}
                disabled={this.component.props.connecting}
            />
            <datalist id={id + '-suggestions'}>
                {suggestions.map((s) => <option value={s} key={s}/>)}
            </datalist>
            {this.makeBrowseButton(browse)}
        </div>);
    }

    public makeBrowseButton(onClick: () => any) {
        return <Button variant={'secondary'} disabled={this.component.props.connecting} onClick={onClick}>
            {tr('Show devices')}
        </Button>;
    }

    public makeRow(label: string, field: React.ReactNode) {
        return <div className={'fx-form-row'} key={label}>
            <Form.Label htmlFor={this.idFor(label)}>{label}</Form.Label>
            {field}
        </div>;
    }

    private idFor(label: string) {
        return `${this.prefix}-${label.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`;
    }
}
