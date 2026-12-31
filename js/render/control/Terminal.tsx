import {FitAddon} from "@xterm/addon-fit";
import * as xterm from "@xterm/xterm";
import React from "react";
import {CoilID} from "../../common/constants";
import {getToRenderIPCPerCoil} from "../../common/IPCConstantsToRenderer";
import {commands} from "../ipc/commands";
import {IPCListenerRef, processIPC} from "../ipc/IPCProvider";
import {TTComponent} from "../TTComponent";

export interface TerminalProps {
    disabled: boolean;
    coil: CoilID;
    // Stays mounted while another tool is open, so its history is still there afterwards
    visible: boolean;
}

// The 16 ANSI colours tuned to the instrument glass; the UD3 uses them for its status screens
const TERMINAL_THEME: xterm.ITheme = {
    background: '#0b0f0e',
    black: '#141b19',
    blue: '#3d95d6',
    brightBlack: '#5f6e69',
    brightBlue: '#7dbdea',
    brightCyan: '#9be0ce',
    brightGreen: '#8fd8b0',
    brightMagenta: '#cfa3ec',
    brightRed: '#f5928c',
    brightWhite: '#ffffff',
    brightYellow: '#f3d27a',
    cursor: '#e39257',
    cursorAccent: '#0b0f0e',
    cyan: '#6fc2a9',
    foreground: '#d6e0dc',
    green: '#4fb884',
    magenta: '#a96ad6',
    red: '#ec5f57',
    selectionBackground: '#3b4a45',
    white: '#c2ceca',
    yellow: '#e6b84a',
};

class CoilPrinterAddon implements xterm.ITerminalAddon {
    private readonly coil: CoilID;
    private listener: IPCListenerRef;

    public constructor(coil: CoilID) {
        this.coil = coil;
    }

    public activate(terminal: xterm.Terminal) {
        if (this.listener) {
            this.dispose();
        }
        this.listener = processIPC.on(getToRenderIPCPerCoil(this.coil).terminal, (s) => terminal.write(s));
    }

    public dispose() {
        processIPC.removeListener(this.listener);
        this.listener = undefined;
    }
}

export class Terminal extends TTComponent<TerminalProps, {}> {
    private readonly terminalDivRef: React.RefObject<HTMLDivElement>;
    private readonly fitter: FitAddon;
    private terminal?: xterm.Terminal;
    private observer?: ResizeObserver;
    private openTimeout: ReturnType<typeof setTimeout>;

    constructor(props: any) {
        super(props);
        this.terminalDivRef = React.createRef();
        this.fitter = new FitAddon();
    }

    public render(): React.ReactNode {
        return <div
            className={'tt-terminal'}
            ref={this.terminalDivRef}
            style={this.props.visible ? undefined : {display: 'none'}}
        />;
    }

    public componentDidMount() {
        // Not opened right away: React's strict mode unmounts every component once directly after
        // mounting it, and xterm throws when it is disposed of while still starting up.
        this.openTimeout = setTimeout(() => {
            if (this.terminalDivRef.current) {
                this.terminal = this.setupTerminal();
                this.terminal.open(this.terminalDivRef.current);
                this.fitManually();
                commands(this.props.coil).sendManualCommand('\rcls\r');
                this.observer = new ResizeObserver(() => this.fitManually());
                this.observer.observe(this.terminalDivRef.current);
            }
        }, 0);
    }

    public componentWillUnmount() {
        super.componentWillUnmount();
        clearTimeout(this.openTimeout);
        // The observer was never stored/disconnected before, so it kept firing fitManually()
        // against a disposed (or, if this instance got remounted, a stale) terminal - when
        // several coils' terminals mount in quick succession (as the coil simulation feature
        // does), that races xterm's own resize handling and crashes deep inside xterm.js
        // (Viewport.syncScrollArea reading .dimensions off a torn-down renderer).
        if (this.observer) {
            this.observer.disconnect();
            this.observer = undefined;
        }
        if (this.terminal) {
            this.terminal.dispose();
            this.terminal = undefined;
        }
    }

    private setupTerminal() {
        const terminal = new xterm.Terminal({
            fontFamily: '"Cascadia Mono", Consolas, "DejaVu Sans Mono", monospace',
            fontSize: 14,
            theme: TERMINAL_THEME,
        });
        terminal.loadAddon(this.fitter);
        terminal.loadAddon(new CoilPrinterAddon(this.props.coil));

        // Create Listeners
        terminal.onKey((ev) => {
            if (!this.props.disabled) {
                commands(this.props.coil).sendManualCommand(ev.key);
            }
        });
        return terminal;
    }

    private fitManually() {
        // Hack: The layout rules don't seem to be enough to make the fitter only take the height it has if the terminal
        // already exceeds that, so shrink the terminal vertically and then let the fitter expand it again
        if (this.terminal && this.terminalDivRef.current?.offsetHeight > 0) {
            const minColumns = 70;
            this.terminal.resize(minColumns, 1);
            this.fitter.fit();
            // Hack: When the terminal is not visible, we may end up with near-zero dimensions here. But with those the
            // UD3 startup text does not show properly, so make the terminal big enough for that.
            if (this.terminal.cols < minColumns) {
                this.terminal.resize(minColumns, this.terminal.rows);
            }
        }
    }
}
