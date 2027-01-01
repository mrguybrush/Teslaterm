import React from "react";
import {Form} from "react-bootstrap";
import {CoilID} from "../../common/constants";
import {tr} from "../../common/i18n";
import {TTComponent} from "../TTComponent";
import {MidiInputRouting} from "./MidiInputRouting";

export interface MidiSelectProps {
    label: string;
    coil: CoilID;
    className?: string;
}

/** Picks the MIDI input which plays the given coil. */
export class MidiSourceSelect extends TTComponent<MidiSelectProps, {}> {
    // The same coil has one of these in the overview and one in its own tab
    private static numInstances = 0;
    private readonly instance = MidiSourceSelect.numInstances++;
    private routing?: MidiInputRouting;

    public componentDidMount() {
        this.routing = MidiInputRouting.acquire(this.props.coil);
        this.routing.addListener(this.update);
        this.update();
    }

    public componentWillUnmount() {
        super.componentWillUnmount();
        this.routing.removeListener(this.update);
        this.routing.release();
    }

    public render() {
        const options = this.routing ? this.routing.getOptions() : [];
        const id = `midi-input-${this.instance}`;
        return <div className={'fx-midi-input ' + (this.props.className || '')}>
            <Form.Label htmlFor={id}>{this.props.label}</Form.Label>
            <Form.Select
                size={'sm'}
                id={id}
                value={this.routing ? this.routing.getSelected() : ''}
                disabled={options.length === 0}
                onChange={(ev) => this.routing.select(ev.target.value)}
            >
                <option value={''}>{options.length > 0 ? tr('None') : tr('No MIDI input found')}</option>
                {options.map(({name, value}) => <option value={value} key={value}>{name}</option>)}
            </Form.Select>
        </div>;
    }

    private readonly update = () => this.forceUpdate();
}
