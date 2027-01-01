import React from "react";
import {tr} from "../../common/i18n";

export interface NumberFieldProps {
    label: string;
    value: number;
    min: number;
    max: number;
    disabled: boolean;
    // Otherwise only whole numbers
    decimals?: number;
    onCommit: (value: number) => any;
}

interface NumberFieldState {
    // Only set while the field is being typed in; otherwise it follows the slider.
    draft?: string;
}

/**
 * The number next to a slider, which can also be typed into. Nothing is sent while typing - a half
 * typed "100" would otherwise briefly be a "1" on the coil - only on Enter or when leaving the field.
 */
export class NumberField extends React.Component<NumberFieldProps, NumberFieldState> {
    private discard = false;

    public constructor(props: NumberFieldProps) {
        super(props);
        this.state = {};
    }

    public render() {
        return <input
            type={'text'}
            inputMode={this.props.decimals ? 'decimal' : 'numeric'}
            className={'fx-param-value'}
            aria-label={this.props.label}
            title={tr(
                '{min} to {max}. Enter applies, Esc cancels, arrow keys step.',
                {min: this.props.min, max: this.props.max},
            )}
            disabled={this.props.disabled}
            value={this.state.draft ?? this.props.value}
            onFocus={(ev) => ev.target.select()}
            onChange={(ev) => this.setState({draft: ev.target.value})}
            onBlur={() => this.commitDraft()}
            onKeyDown={(ev) => this.onKeyDown(ev)}
        />;
    }

    private onKeyDown(ev: React.KeyboardEvent<HTMLInputElement>) {
        if (ev.key === 'Enter') {
            ev.currentTarget.blur();
        } else if (ev.key === 'Escape') {
            this.discard = true;
            ev.currentTarget.blur();
        } else if (ev.key === 'ArrowUp' || ev.key === 'ArrowDown') {
            ev.preventDefault();
            const step = (ev.key === 'ArrowUp' ? 1 : -1) * (ev.shiftKey ? 10 : 1);
            this.apply((this.parseDraft() ?? this.props.value) + step);
        }
    }

    private parseDraft(): number | undefined {
        const factor = Math.pow(10, this.props.decimals ?? 0);
        const parsed = this.props.decimals ?
            Math.round(Number.parseFloat(this.state.draft?.replace(',', '.')) * factor) / factor :
            Number.parseInt(this.state.draft, 10);
        return Number.isFinite(parsed) ? parsed : undefined;
    }

    private commitDraft() {
        const value = this.parseDraft();
        if (!this.discard && value !== undefined) {
            this.apply(value);
        } else {
            this.setState({draft: undefined});
        }
        this.discard = false;
    }

    private apply(value: number) {
        const clamped = Math.max(this.props.min, Math.min(this.props.max, value));
        this.setState({draft: undefined});
        if (clamped !== this.props.value) {
            this.props.onCommit(clamped);
        }
    }
}
