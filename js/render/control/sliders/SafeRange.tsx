import React from "react";
import {tr} from "../../../common/i18n";
import {fillStyle} from "../../ui/fill";

export interface SafeRangeProps {
    label: string;
    min: number;
    max: number;
    value: number;
    setValue: (value: number) => any;
    visuallyEnabled: boolean;
    disabled: boolean;
    // While this is set the value can not be raised, and a drag ends when it gets set
    locked: boolean;
}

interface Drag {
    value: number;
    // The value rises towards this, but never jumps to it
    target: number;
}

// Share of the whole range by which the value can rise in one second
const RISE_PER_SECOND = 0.15;
const TICK_MS = 50;
// The further the mouse is above or below the slider, the finer it gets
const FINE_STEPS: ReadonlyArray<[distance: number, factor: number]> = [[120, 0.1], [50, 0.3]];
// Pulling down this fast always has the full effect, no matter where the mouse is
const FAST_PX_PER_MS = 0.5;
const MAX_EVENT_MS = 20;
// A hand is never completely still. This far back does not yet end the rise.
const JITTER_PX = 3;
// It takes a moment until a new value comes back from the main process. Until then the old one may be shown.
const ECHO_MS = 500;

/**
 * Slider for values where a slip of the hand must not have an effect: the value does not jump to the mouse, but moves
 * with it. Downward at once, upward only slowly and only for as long as the mouse is held.
 */
export class SafeRange extends React.Component<SafeRangeProps> {
    private readonly areaRef = React.createRef<HTMLDivElement>();
    private readonly inputRef = React.createRef<HTMLInputElement>();
    private timer?: ReturnType<typeof setInterval>;
    // Not in the state: several mouse events can arrive before that is updated
    private drag?: Drag;
    private lastX = 0;
    private lastTime = 0;
    private backwards = 0;
    private readonly sent = new Map<number, number>();
    private lastSent?: number;

    public componentDidUpdate(old: SafeRangeProps) {
        if (!this.drag) {
            return;
        }
        const {disabled, locked, max, min, value} = this.props;
        // Something else changed the value, such as a show. That must not be overwritten by continuing to rise.
        const changedElsewhere = value !== old.value && !this.wasSent(value);
        if (disabled || (locked && !old.locked) || max !== old.max || min !== old.min || changedElsewhere) {
            this.endDrag();
        }
    }

    public componentWillUnmount() {
        this.endDrag();
    }

    public render() {
        const {disabled, label, max, min, visuallyEnabled} = this.props;
        const {drag} = this;
        const value = drag ? Math.floor(drag.value) : this.props.value;
        return <div
            className={'fx-safe-range' + (disabled ? ' disabled' : '')}
            ref={this.areaRef}
            title={tr('Down works at once, up only slowly while holding. Further away from the slider it gets finer.')}
            onPointerDown={(ev) => this.onPointerDown(ev)}
            onPointerMove={(ev) => this.onPointerMove(ev)}
            onLostPointerCapture={() => this.endDrag()}
        >
            <input
                ref={this.inputRef}
                className={visuallyEnabled ? 'tt-slider' : 'tt-slider-gray'}
                type={'range'}
                aria-label={label}
                min={min}
                max={max}
                value={value}
                style={fillStyle(value, min, max)}
                // Only for assistive technology, mouse and keys are handled here
                onChange={(ev) => this.step(ev.target.valueAsNumber - this.current)}
                onKeyDown={(ev) => this.onKeyDown(ev)}
                disabled={disabled}
            />
            {drag && drag.target - drag.value >= 1 &&
                <i className={'fx-safe-range-target'} style={fillStyle(drag.target, min, max)}/>}
        </div>;
    }

    private get current() {
        if (this.drag) {
            return Math.floor(this.drag.value);
        }
        return this.lastSent !== undefined && this.wasSent(this.lastSent) ? this.lastSent : this.props.value;
    }

    private get thumbSize() {
        return parseFloat(getComputedStyle(this.inputRef.current).getPropertyValue('--t')) || 20;
    }

    private get valuePerPixel() {
        return (this.props.max - this.props.min) / (this.areaRef.current.clientWidth - this.thumbSize);
    }

    private onPointerDown(ev: React.PointerEvent<HTMLDivElement>) {
        if (ev.button !== 0 || this.props.disabled) {
            return;
        }
        // Would otherwise take the focus away again
        ev.preventDefault();
        this.inputRef.current.focus();
        ev.currentTarget.setPointerCapture(ev.pointerId);
        this.lastX = ev.clientX;
        this.lastTime = ev.timeStamp;
        this.backwards = 0;
        const {min} = this.props;
        let value = this.current;
        const left = this.areaRef.current.getBoundingClientRect().left + this.thumbSize / 2;
        const clicked = min + (ev.clientX - left) * this.valuePerPixel;
        if (clicked < value - this.thumbSize / 2 * this.valuePerPixel) {
            value = Math.max(min, Math.round(clicked));
            this.send(value);
        }
        this.setDrag({target: value, value});
        clearInterval(this.timer);
        window.addEventListener('keydown', this.endDrag, true);
        let last = performance.now();
        this.timer = setInterval(() => {
            const now = performance.now();
            this.rise(Math.min(now - last, 2 * TICK_MS));
            last = now;
        }, TICK_MS);
    }

    private onPointerMove(ev: React.PointerEvent<HTMLDivElement>) {
        const {drag} = this;
        if (!drag || !ev.currentTarget.hasPointerCapture(ev.pointerId)) {
            return;
        }
        const pixels = ev.clientX - this.lastX;
        // The time the mouse was not moving does not count
        const speed = pixels / Math.max(1, Math.min(MAX_EVENT_MS, ev.timeStamp - this.lastTime));
        this.lastX = ev.clientX;
        this.lastTime = ev.timeStamp;
        const {bottom, top} = this.areaRef.current.getBoundingClientRect();
        const distance = Math.max(top - ev.clientY, ev.clientY - bottom);
        const fine = FINE_STEPS.find(([from]) => distance >= from)?.[1] ?? 1;
        const change = pixels * this.valuePerPixel * (speed <= -FAST_PX_PER_MS ? 1 : fine);
        const {max, min} = this.props;
        if (pixels >= 0) {
            this.backwards = pixels > 0 ? 0 : this.backwards;
            this.setDrag({...drag, target: Math.min(max, drag.target + change)});
            return;
        }
        this.backwards -= pixels;
        if (drag.target > drag.value && this.backwards < JITTER_PX) {
            return;
        }
        // Whatever it was still rising to does not count any more
        const value = Math.max(min, drag.value + change);
        this.applyDrag(value, value);
    }

    private rise(elapsedMs: number) {
        const {drag} = this;
        if (drag && !this.props.locked && drag.value < drag.target) {
            const step = (this.props.max - this.props.min) * RISE_PER_SECOND * elapsedMs / 1000;
            this.applyDrag(Math.min(drag.target, drag.value + step), drag.target);
        }
    }

    private applyDrag(value: number, target: number) {
        const before = this.current;
        this.setDrag({target, value});
        if (Math.floor(value) !== before) {
            this.send(Math.floor(value));
        }
    }

    // A property because it is also a listener: any key, such as the one starting a show, ends the drag
    private readonly endDrag = () => {
        clearInterval(this.timer);
        window.removeEventListener('keydown', this.endDrag, true);
        if (this.drag) {
            this.setDrag(undefined);
        }
    }

    private onKeyDown(ev: React.KeyboardEvent) {
        const size = ev.shiftKey ? 10 : 1;
        const change = {
            ArrowDown: -size, ArrowLeft: -size, ArrowRight: size, ArrowUp: size, End: 0, Home: -Infinity,
            PageDown: -10, PageUp: 10,
        }[ev.key];
        if (change !== undefined) {
            ev.preventDefault();
            this.step(change);
        }
    }

    private setDrag(drag: Drag | undefined) {
        this.drag = drag;
        this.forceUpdate();
    }

    private step(change: number) {
        const value = Math.max(this.props.min, Math.min(this.props.max, this.current + Math.min(10, change)));
        if (value !== this.current && !(change > 0 && this.props.locked)) {
            if (this.drag) {
                this.setDrag({target: value, value});
            }
            this.send(value);
        }
    }

    private send(value: number) {
        this.lastSent = value;
        this.sent.set(value, Date.now());
        this.props.setValue(value);
    }

    private wasSent(value: number) {
        return Date.now() - (this.sent.get(value) ?? 0) < ECHO_MS;
    }
}
