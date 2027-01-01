import React from "react";
import {tr} from "../../../common/i18n";
import {formatTime} from "./ShowTimeline";

export interface TimeFieldProps {
    label: string;
    // In seconds
    value: number;
    onCommit: (value: number) => any;
}

interface TimeFieldState {
    // Only set while typing
    draft?: string;
}

/** Understands "75", "75.5", "75,5" and "1:15.5". */
function parseTime(text: string): number | undefined {
    const match = /^\s*(?:(\d+):)?(\d+(?:[.,]\d*)?)\s*$/.exec(text);
    return match ? Number(match[1] ?? 0) * 60 + Number(match[2].replace(',', '.')) : undefined;
}

export class TimeField extends React.Component<TimeFieldProps, TimeFieldState> {
    private discard = false;

    constructor(props: TimeFieldProps) {
        super(props);
        this.state = {};
    }

    public render() {
        return <label className={'fx-show-time-field'}>
            <span>{this.props.label}</span>
            <input
                type={'text'}
                className={'fx-param-value'}
                title={tr('Minutes and seconds, or only seconds. Enter applies, Esc cancels.')}
                value={this.state.draft ?? formatTime(this.props.value, 2)}
                onFocus={(ev) => ev.target.select()}
                onChange={(ev) => this.setState({draft: ev.target.value})}
                onBlur={() => this.commit()}
                onKeyDown={(ev) => {
                    if (ev.key === 'Enter' || ev.key === 'Escape') {
                        this.discard = ev.key === 'Escape';
                        ev.currentTarget.blur();
                    }
                }}
            />
        </label>;
    }

    private commit() {
        const value = this.state.draft === undefined ? undefined : parseTime(this.state.draft);
        if (!this.discard && value !== undefined) {
            this.props.onCommit(value);
        }
        this.discard = false;
        this.setState({draft: undefined});
    }
}
