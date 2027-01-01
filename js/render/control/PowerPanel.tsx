import React from "react";
import {Button, Modal} from "react-bootstrap";
import {tr} from "../../common/i18n";
import {getToMainIPCPerCoil, IPC_CONSTANTS_TO_MAIN} from "../../common/IPCConstantsToMain";
import {IUD3State} from "../../common/IPCConstantsToRenderer";
import {processIPC} from "../ipc/IPCProvider";
import {TTComponent} from "../TTComponent";
import {CoilPhase} from "./CoilPhase";
import {TabControlLevel} from "./SingleCoilTab";

export interface PowerPanelProps {
    level: TabControlLevel;
    phase: CoilPhase;
    // Unset in the central tab, where the coils can all be in different states.
    udState?: IUD3State;
    disabled: boolean;
    onDischarge?: () => void;
}

interface PowerPanelState {
    warning?: { title: string, text: string, action: string, onOk: () => any };
    discharging: boolean;
}

function sendKill(level: TabControlLevel, kill: boolean) {
    const channel = level.level === 'central-control' ?
        IPC_CONSTANTS_TO_MAIN.commands.setAllKillState :
        getToMainIPCPerCoil(level.coil).commands.setKillState;
    processIPC.send(channel, kill);
}

/** Also shown on its own while the panel is folded away. */
export function KillButton(props: { level: TabControlLevel, disabled: boolean, onKill?: () => any }) {
    return <button
        type={'button'}
        className={'fx-kill'}
        title={props.level.level === 'central-control' ?
            tr('Stops every connected coil. F9 or Pause does the same from anywhere.') :
            tr('Stops this coil. F9 or Pause stops every connected coil from anywhere.')}
        onClick={() => {
            props.onKill?.();
            sendKill(props.level, true);
        }}
        disabled={props.disabled}
    >
        {tr('KILL')} <span className={'fx-kbd'}>F9</span>
    </button>;
}

/** State of the coil and everything that switches power, always in the same place on screen. */
export class PowerPanel extends TTComponent<PowerPanelProps, PowerPanelState> {
    constructor(props: PowerPanelProps) {
        super(props);
        this.state = {discharging: false};
    }

    public render(): React.ReactNode {
        const {disabled, phase, udState} = this.props;
        const discharging = this.state.discharging && udState?.transientActive && !udState.busActive;
        const isCentral = this.props.level.level === 'central-control';
        return <section className={'fx-card fx-power'} aria-label={tr('Power')}>
            <div className={'fx-plate ' + phase.key} role={'status'}>
                <div className={'fx-plate-word'}>{discharging ? tr('Discharging') : phase.word}</div>
                <div className={'fx-plate-detail'}>
                    {discharging ? tr('Bus off, interrupter at low power') : phase.detail}
                </div>
            </div>
            {isCentral ? this.renderCentralSwitches() : this.renderSwitches()}
            <KillButton
                level={this.props.level}
                disabled={disabled}
                onKill={() => this.setState({discharging: false})}
            />
            <div className={'fx-power-foot'}>
                <Button
                    variant={phase.key === 'killed' ? 'primary' : 'secondary'}
                    onClick={() => this.resetKill()}
                    disabled={disabled}
                    style={this.props.onDischarge ? undefined : {gridColumn: '1 / -1'}}
                >
                    {tr('Reset kill')}
                </Button>
                {this.props.onDischarge && <Button
                    variant={discharging ? 'warning' : 'secondary'}
                    onClick={() => this.askDischarge()}
                    disabled={disabled}
                >
                    {tr('Discharge')}
                </Button>}
            </div>
            {this.renderWarning()}
        </section>;
    }

    private renderSwitches() {
        const {disabled, udState} = this.props;
        const busOn = udState.busActive;
        const trOn = udState.transientActive;
        const busFixed = !udState.busControllable;
        return <div className={'fx-switches'}>
            <button
                type={'button'}
                className={'fx-switch'}
                aria-pressed={busOn}
                aria-label={busOn ? tr('Bus off') : tr('Bus on')}
                onClick={() => busOn ? this.setBus(false) : this.askBusOn()}
                disabled={disabled || busFixed}
            >
                <span className={'fx-switch-name'}>{tr('Bus')}</span>
                <span className={'fx-switch-knob'}/>
                <span className={'fx-switch-action'}>
                    {busOn ? tr('On') : tr('Off')}{busFixed && tr(', not switchable')}
                </span>
            </button>
            <button
                type={'button'}
                className={'fx-switch'}
                aria-pressed={trOn}
                aria-label={trOn ? tr('TR stop') : tr('TR start')}
                onClick={() => this.setTR(!trOn)}
                disabled={disabled}
            >
                <span className={'fx-switch-name'}>{tr('TR')}</span>
                <span className={'fx-switch-knob'}/>
                <span className={'fx-switch-action'}>{trOn ? tr('Running') : tr('Stopped')}</span>
            </button>
        </div>;
    }

    private renderCentralSwitches() {
        const makeButton = (label: string, onClick: () => any) => <Button
            variant={'secondary'}
            onClick={onClick}
            disabled={this.props.disabled}
        >{label}</Button>;
        return <>
            <div className={'fx-pair'}>
                <span className={'fx-pair-name'}>{tr('Bus')}</span>
                {makeButton(tr('All on'), () => this.askBusOn())}
                {makeButton(tr('All off'), () => this.setBus(false))}
            </div>
            <div className={'fx-pair'}>
                <span className={'fx-pair-name'}>{tr('TR')}</span>
                {makeButton(tr('Start all'), () => this.setTR(true))}
                {makeButton(tr('Stop all'), () => this.setTR(false))}
            </div>
        </>;
    }

    private get commands() {
        return this.props.level.level === 'central-control' ?
            IPC_CONSTANTS_TO_MAIN.commands :
            getToMainIPCPerCoil(this.props.level.coil).commands;
    }

    private setBus(on: boolean) {
        this.setState({discharging: false});
        processIPC.send(this.commands.setBusState, on);
    }

    private setTR(on: boolean) {
        this.setState({discharging: false});
        processIPC.send(this.commands.setTRState, on);
    }

    private resetKill() {
        this.setState({discharging: false});
        sendKill(this.props.level, false);
    }

    private askBusOn() {
        this.setState({warning: {
            action: tr('Energize'),
            onOk: () => this.setBus(true),
            text: this.props.level.level === 'central-control' ?
                tr('The bus of every connected coil will be energized. Make sure nobody is near them.') :
                tr('The coil will be energized. Make sure nobody is near it.'),
            title: tr('Energize the coil?'),
        }});
    }

    private askDischarge() {
        this.setState({warning: {
            action: tr('Discharge'),
            onOk: () => {
                this.setState({discharging: true});
                this.props.onDischarge();
            },
            // tslint:disable-next-line:max-line-length
            text: tr('The bus is switched off and TR runs at low power (ontime 50 µs, 40 BPS) to discharge the coil.'),
            title: tr('Discharge the coil?'),
        }});
    }

    private renderWarning() {
        const {warning} = this.state;
        const close = () => this.setState({warning: undefined});
        return <Modal show={warning !== undefined} onHide={close} centered>
            <Modal.Header><Modal.Title>{warning?.title}</Modal.Title></Modal.Header>
            <Modal.Body>{warning?.text}</Modal.Body>
            <Modal.Footer>
                <Button variant={'secondary'} onClick={close}>{tr('Abort')}</Button>
                <Button
                    variant={'primary'}
                    disabled={this.props.disabled}
                    onClick={() => {
                        warning.onOk();
                        close();
                    }}
                >
                    {warning?.action}
                </Button>
            </Modal.Footer>
        </Modal>;
    }
}
