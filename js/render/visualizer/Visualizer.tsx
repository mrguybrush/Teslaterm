import React from "react";
import {Fullscreen, FullscreenExit, PinAngle, PinAngleFill, Sliders} from "react-bootstrap-icons";
import {tr} from "../../common/i18n";
import {IPC_CONSTANTS_TO_MAIN} from "../../common/IPCConstantsToMain";
import {IPC_CONSTANTS_TO_RENDERER} from "../../common/IPCConstantsToRenderer";
import {CoilPortrait} from "../connect/CoilPortrait";
import {processIPC} from "../ipc/IPCProvider";
import {TTComponent} from "../TTComponent";
import {Remembered} from "../ui/Remembered";
import {CalibrationPanel} from "./CalibrationPanel";
import {MusicVoices} from "./MusicVoices";

const onTop = new Remembered<boolean>('flux-visualizer-on-top', (stored) => stored === true);

/** The whole content of the visualization window. */
export class Visualizer extends TTComponent<{}, { started: boolean, fullscreen: boolean, awake: boolean, calibrating: boolean }> {
    private readonly music = new MusicVoices();
    private sleepTimer?: number;

    constructor(props: {}) {
        super(props);
        this.state = {awake: false, calibrating: false, fullscreen: false, started: false};
    }

    public componentDidMount() {
        this.addIPCListener(IPC_CONSTANTS_TO_RENDERER.visualizerEvent, (event) => {
            this.music.handle(event, performance.now());
            if (!this.state.started && (event.type === 'noteOn' || (event.type === 'pulses' && event.pulses))) {
                this.setState({started: true});
            }
        });
        window.addEventListener('keydown', this.onKeyDown, true);
        document.addEventListener('fullscreenchange', this.onFullscreenChange);
        processIPC.send(IPC_CONSTANTS_TO_MAIN.visualizer.setOnTop, onTop.value);
    }

    public componentWillUnmount() {
        super.componentWillUnmount();
        window.removeEventListener('keydown', this.onKeyDown, true);
        document.removeEventListener('fullscreenchange', this.onFullscreenChange);
        window.clearTimeout(this.sleepTimer);
    }

    public render() {
        const pinLabel = tr('Always in front of other windows');
        const {awake, calibrating, fullscreen, started} = this.state;
        const fullscreenLabel = tr(fullscreen ? 'Leave full screen' : 'Full screen');
        return <div
            className={'fx-visualizer' + (started ? '' : ' idle') + (awake ? ' awake' : '') + (calibrating ? ' calibrating' : '')}
            onMouseMove={this.wake}
            onDoubleClick={toggleFullscreen}
        >
            <CoilPortrait excited={false} music={this.music}/>
            {!this.state.started && <p>
                {tr('Play some music in the main window. Double-click or F11 for full screen.')}
            </p>}
            <button
                type={'button'}
                className={'fx-icon-btn'}
                title={pinLabel}
                aria-label={pinLabel}
                aria-pressed={onTop.value}
                onMouseDown={(ev) => ev.preventDefault()}
                onDoubleClick={(ev) => ev.stopPropagation()}
                onClick={() => {
                    onTop.set(!onTop.value);
                    processIPC.send(IPC_CONSTANTS_TO_MAIN.visualizer.setOnTop, onTop.value);
                    this.forceUpdate();
                }}
            >{onTop.value ? <PinAngleFill/> : <PinAngle/>}</button>
            <button
                type={'button'}
                className={'fx-icon-btn fx-visualizer-fullscreen'}
                title={fullscreenLabel}
                aria-label={fullscreenLabel}
                onMouseDown={(ev) => ev.preventDefault()}
                onDoubleClick={(ev) => ev.stopPropagation()}
                onClick={toggleFullscreen}
            >{fullscreen ? <FullscreenExit/> : <Fullscreen/>}</button>
            <button
                type={'button'}
                className={'fx-icon-btn fx-visualizer-calibrate'}
                title={tr('Match to the real coil')}
                aria-label={tr('Match to the real coil')}
                aria-pressed={calibrating}
                onMouseDown={(ev) => ev.preventDefault()}
                onDoubleClick={(ev) => ev.stopPropagation()}
                onClick={() => this.setState({calibrating: !calibrating})}
            ><Sliders/></button>
            {calibrating && <CalibrationPanel music={this.music}/>}
        </div>;
    }

    private readonly onFullscreenChange = () => this.setState({fullscreen: document.fullscreenElement !== null});

    // In full screen the buttons and the pointer only show up while the mouse is being moved
    private readonly wake = () => {
        window.clearTimeout(this.sleepTimer);
        this.sleepTimer = window.setTimeout(() => this.setState({awake: false}), 2500);
        if (!this.state.awake) {
            this.setState({awake: true});
        }
    }

    // KILL has to work here as well, this window has the focus while it is watched
    private readonly onKeyDown = (ev: KeyboardEvent) => {
        if (ev.key === 'F9' || ev.key === 'Pause') {
            processIPC.send(IPC_CONSTANTS_TO_MAIN.commands.setAllKillState, true);
        } else if (ev.key === 'F11') {
            toggleFullscreen();
        } else {
            return;
        }
        ev.preventDefault();
    }
}

// Esc ends it without any help
function toggleFullscreen() {
    const change = document.fullscreenElement ?
        document.exitFullscreen() : document.documentElement.requestFullscreen();
    change.catch((err) => console.warn('Changing to full screen:', err));
}
