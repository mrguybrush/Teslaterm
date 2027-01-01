import React from "react";
import {ChevronDown, ChevronUp, FullscreenExit, Fullscreen} from "react-bootstrap-icons";
import {tr} from "../../common/i18n";

export interface DockTool<Key> {
    key: Key;
    name: string;
    icon: React.ReactNode;
    // Shown as a small lamp on the tab, for tools which keep working while another one is open
    active?: boolean;
}

export type DockSize = 'normal' | 'full' | 'closed';

export interface ToolDockProps<Key> {
    tools: Array<DockTool<Key>>;
    selected: Key;
    size: DockSize;
    select: (key: Key) => any;
    setSize: (size: DockSize) => any;
    // Puts a tool directly before or after another one
    move: (key: Key, target: Key, after: boolean) => any;
    // Shown at the end of the tabs
    extra?: React.ReactNode;
    children: React.ReactNode;
}

interface ToolDockState {
    // Tab that is being moved
    moving?: string | number;
    // Share of the space below the top bar
    fraction: number;
}

const STORAGE_KEY = 'flux-dock-fraction';
const DEFAULT_FRACTION = .44;
const MIN_FRACTION = .2;
const MAX_FRACTION = .82;
// Moving the mouse less than this is still a click on the tab
const MOVE_FROM_PX = 6;

function clampFraction(value: number) {
    return Math.max(MIN_FRACTION, Math.min(MAX_FRACTION, value));
}

function loadFraction() {
    const stored = Number.parseFloat(localStorage.getItem(STORAGE_KEY));
    return Number.isFinite(stored) ? clampFraction(stored) : DEFAULT_FRACTION;
}

/** Holds the tools below the scope. Its height is dragged with the grip and remembered. */
export class ToolDock<Key extends string | number> extends React.Component<ToolDockProps<Key>, ToolDockState> {
    private readonly dockRef = React.createRef<HTMLDivElement>();
    // Between the pointer and the top of the tools, so that they don't jump when grabbed
    private grabOffset = 0;
    private readonly tabRefs = new Map<Key, HTMLButtonElement>();
    private pressed?: { key: Key, x: number };

    public constructor(props: ToolDockProps<Key>) {
        super(props);
        this.state = {fraction: loadFraction()};
    }

    public render() {
        const {selected, size, tools} = this.props;
        const height = {closed: undefined, full: '100%', normal: `${this.state.fraction * 100}%`}[size];
        const resizable = size === 'normal';
        const openLabel = size === 'closed' ? tr('Show tools') : tr('Hide tools');
        const fullLabel = size === 'full' ? tr('Show the scope again') : tr('Use the whole height');
        return <>
            {size !== 'full' && <div
                className={'fx-dock-grip' + (resizable ? '' : ' off')}
                role={'separator'}
                aria-orientation={'horizontal'}
                aria-label={tr('Height of the tools')}
                aria-valuenow={Math.round(this.state.fraction * 100)}
                tabIndex={resizable ? 0 : -1}
                title={resizable ? tr('Drag to resize, double-click to reset') : undefined}
                onPointerDown={(ev) => resizable && this.onGrab(ev)}
                onPointerMove={(ev) => this.onDrag(ev)}
                onDoubleClick={() => this.setFraction(DEFAULT_FRACTION)}
                onKeyDown={(ev) => {
                    if (resizable && (ev.key === 'ArrowUp' || ev.key === 'ArrowDown')) {
                        ev.preventDefault();
                        this.setFraction(this.state.fraction + (ev.key === 'ArrowUp' ? .03 : -.03));
                    }
                }}
            />}
            <div
                className={'fx-dock' + (size === 'closed' ? ' closed' : '')}
                ref={this.dockRef}
                style={{height, marginTop: size === 'full' ? 0 : undefined}}
            >
                <div
                    className={'fx-dock-tabs' + (this.state.moving !== undefined ? ' moving' : '')}
                    role={'tablist'}
                    onPointerMove={(ev) => this.onTabMove(ev)}
                    onPointerUp={() => this.endTabMove()}
                    onLostPointerCapture={() => this.endTabMove()}
                >
                    {tools.map((tool) => <button
                        type={'button'}
                        role={'tab'}
                        key={tool.key}
                        ref={(el) => el ? this.tabRefs.set(tool.key, el) : this.tabRefs.delete(tool.key)}
                        className={'fx-dock-tab' + (tool.key === this.state.moving ? ' moved' : '')}
                        onPointerDown={(ev) => {
                            if (ev.button === 0) {
                                this.pressed = {key: tool.key, x: ev.clientX};
                            }
                        }}
                        aria-label={tool.name}
                        title={tool.name}
                        aria-selected={size !== 'closed' && tool.key === selected}
                        onClick={() => this.props.select(tool.key)}
                    >
                        {tool.icon} <span>{tool.name}</span>
                        {tool.active && <i className={'fx-lamp live'}/>}
                    </button>)}
                    <div className={'fx-top-spacer'}/>
                    {this.props.extra}
                    {size !== 'closed' && <button
                        type={'button'}
                        className={'fx-icon-btn'}
                        title={fullLabel}
                        aria-label={fullLabel}
                        onClick={() => this.props.setSize(size === 'full' ? 'normal' : 'full')}
                    >{size === 'full' ? <FullscreenExit/> : <Fullscreen/>}</button>}
                    <button
                        type={'button'}
                        className={'fx-icon-btn'}
                        title={openLabel}
                        aria-label={openLabel}
                        onClick={() => this.props.setSize(size === 'closed' ? 'normal' : 'closed')}
                    >{size === 'closed' ? <ChevronUp/> : <ChevronDown/>}</button>
                </div>
                <div className={'fx-dock-content' + (size === 'closed' ? ' closed' : '')}>
                    {this.props.children}
                </div>
            </div>
        </>;
    }

    private onTabMove(ev: React.PointerEvent<HTMLDivElement>) {
        if (!this.pressed || !(ev.buttons & 1)) {
            this.pressed = undefined;
            return;
        }
        const {key, x} = this.pressed;
        if (this.state.moving === undefined) {
            if (Math.abs(ev.clientX - x) < MOVE_FROM_PX) {
                return;
            }
            // Not the tab itself, it loses the pointer when its place in the document changes. This also keeps the end
            // of the movement from being a click on the tab.
            ev.currentTarget.setPointerCapture(ev.pointerId);
            this.setState({moving: key});
        }
        const keys = this.props.tools.map((tool) => tool.key);
        const own = keys.indexOf(key);
        const center = (i: number) => {
            const rect = this.tabRefs.get(keys[i]).getBoundingClientRect();
            return rect.left + rect.width / 2;
        };
        let target = own;
        while (target + 1 < keys.length && ev.clientX > center(target + 1)) {
            ++target;
        }
        while (target <= own && target > 0 && ev.clientX < center(target - 1)) {
            --target;
        }
        if (target !== own) {
            this.props.move(key, keys[target], target > own);
        }
    }

    private endTabMove() {
        this.pressed = undefined;
        if (this.state.moving !== undefined) {
            this.setState({moving: undefined});
        }
    }

    private onGrab(ev: React.PointerEvent<HTMLDivElement>) {
        this.grabOffset = (this.dockRef.current?.getBoundingClientRect().top ?? ev.clientY) - ev.clientY;
        ev.currentTarget.setPointerCapture(ev.pointerId);
    }

    private onDrag(ev: React.PointerEvent<HTMLDivElement>) {
        if (!ev.currentTarget.hasPointerCapture(ev.pointerId)) {
            return;
        }
        const stage = this.dockRef.current?.parentElement?.getBoundingClientRect();
        if (stage && stage.height > 0) {
            this.setFraction((stage.bottom - ev.clientY - this.grabOffset) / stage.height);
        }
    }

    private setFraction(value: number) {
        const fraction = clampFraction(value);
        this.setState({fraction});
        localStorage.setItem(STORAGE_KEY, fraction.toFixed(3));
    }
}
