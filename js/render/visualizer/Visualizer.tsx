import React from "react";
import {PinAngle, PinAngleFill} from "react-bootstrap-icons";
import {tr} from "../../common/i18n";
import {IPC_CONSTANTS_TO_MAIN} from "../../common/IPCConstantsToMain";
import {IPC_CONSTANTS_TO_RENDERER} from "../../common/IPCConstantsToRenderer";
import {CoilPortrait} from "../connect/CoilPortrait";
import {processIPC} from "../ipc/IPCProvider";
import {TTComponent} from "../TTComponent";
import {Remembered} from "../ui/Remembered";
import {MusicVoices} from "./MusicVoices";

const onTop = new Remembered<boolean>('flux-visualizer-on-top', (stored) => stored === true);

/** The whole content of the visualization window. */
export class Visualizer extends TTComponent<{}, { started: boolean }> {
    private readonly music = new MusicVoices();

    constructor(props: {}) {
        super(props);
        this.state = {started: false};
    }

    public componentDidMount() {
        this.addIPCListener(IPC_CONSTANTS_TO_RENDERER.visualizerEvent, (event) => {
            this.music.handle(event, performance.now());
            if (!this.state.started && (event.type === 'noteOn' || (event.type === 'pulses' && event.pulses))) {
                this.setState({started: true});
            }
        });
        window.addEventListener('keydown', this.onKeyDown, true);
        processIPC.send(IPC_CONSTANTS_TO_MAIN.visualizer.setOnTop, onTop.value);
    }

    public componentWillUnmount() {
        super.componentWillUnmount();
        window.removeEventListener('keydown', this.onKeyDown, true);
    }

    public render() {
        const pinLabel = tr('Always in front of other windows');
        return <div
            className={'fx-visualizer' + (this.state.started ? '' : ' idle')}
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
        </div>;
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
