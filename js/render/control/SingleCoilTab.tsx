import React from "react";
import {
    BarChartSteps,
    Bug,
    CameraVideo,
    Film,
    GridFill,
    MusicNoteList,
    Sliders2Vertical,
    Soundwave,
    Terminal as TerminalIcon,
} from "react-bootstrap-icons";
import {CoilID} from "../../common/constants";
import {TextKey, tr} from "../../common/i18n";
import {
    ConnectionStatus,
    getToRenderIPCPerCoil,
    IPC_CONSTANTS_TO_RENDERER,
    ISliderState,
    IUD3State,
} from "../../common/IPCConstantsToRenderer";
import {TTConfig} from "../../common/TTConfig";
import {SyncedUIConfig} from "../../common/UIConfig";
import {TTComponent} from "../TTComponent";
import {BarFold, foldedBars} from "./BarFold";
import {getCoilPhase} from "./CoilPhase";
import {EqualizerPanel} from "./EqualizerPanel";
import {GDTPanel} from "./GDTPanel";
import {Gauges} from "./gauges/Gauges";
import {MenuBar} from "./menu/Menu";
import {VideoPanel} from "../flightrecord/VideoPanel";
import {MidiPlaylistPanel} from "./MidiPlaylistPanel";
import {NoteCapture, PianoPanel} from "./PianoPanel";
import {pianoSettings} from "./PianoSettings";
import {KillButton} from "./PowerPanel";
import {ShowPanel} from "./show/ShowPanel";
import {FrequencyScopePanel} from "./scope/FrequencyScopePanel";
import {Oscilloscope} from "./scope/Oscilloscope";
import {Sliders} from "./sliders/Sliders";
import {Terminal} from "./Terminal";
import {TelemetryDebugPanel} from "./TelemetryDebugPanel";
import {Toasts, ToastsProps} from "./Toasts";
import {DockSize, DockTool, ToolDock} from "./ToolDock";
import {applyOrder, toolOrder} from "./ToolOrder";

export type TabControlLevelBase<Single, Central> =
    ({ level: 'single-coil' | 'combined' } & Single) |
    ({ level: 'central-control' } & Central);

export type TabControlLevel = TabControlLevelBase<{ coil: CoilID }, {}>;

export interface SingleCoilTabProps {
    allowInteraction: boolean;
    ttConfig: TTConfig;
    connectionStatus: ConnectionStatus;
    coil: CoilID;
    coilName?: string;
    ud3State: IUD3State;
    toasts: ToastsProps;
    level: 'single-coil' | 'combined';
    returnToConnect: () => any;
    config: SyncedUIConfig;
    setDarkMode: (newVal: boolean) => any;
}

enum Tool {
    terminal,
    midi_playlist,
    show,
    equalizer,
    video,
    piano,
    frequency,
    gdt,
    debug,
}

const TOOLS: Array<DockTool<Tool> & { name: TextKey }> = [
    {key: Tool.terminal, name: 'Terminal', icon: <TerminalIcon/>},
    {key: Tool.midi_playlist, name: 'MIDI Playlist', icon: <MusicNoteList/>},
    {key: Tool.show, name: 'Show', icon: <Film/>},
    {key: Tool.piano, name: 'Piano', icon: <GridFill/>},
    {key: Tool.equalizer, name: 'Equalizer', icon: <Sliders2Vertical/>},
    {key: Tool.video, name: 'Flight Session', icon: <CameraVideo/>},
    {key: Tool.frequency, name: 'Frequency', icon: <Soundwave/>},
    {key: Tool.gdt, name: 'GDT', icon: <BarChartSteps/>},
    {key: Tool.debug, name: 'Debug', icon: <Bug/>},
];

interface SingleCoilTabState {
    tool: Tool;
    dockSize: DockSize;
    pianoActive: boolean;
    showActive: boolean;
    // Records what is played on the piano into a show
    capture?: NoteCapture;
}

export class SingleCoilTab extends TTComponent<SingleCoilTabProps, SingleCoilTabState> {
    private sliders?: ISliderState;
    private stopListening: Array<() => void> = [];

    constructor(props) {
        super(props);
        this.state = {dockSize: 'normal', pianoActive: pianoSettings.active.value, showActive: false, tool: Tool.terminal};
    }

    public componentDidMount() {
        this.stopListening = [foldedBars, toolOrder].map((setting) => setting.listen(() => this.forceUpdate()));
        this.addIPCListener(
            getToRenderIPCPerCoil(this.props.coil).sliders.syncSettings, (sliders) => this.sliders = sliders,
        );
        this.addIPCListener(IPC_CONSTANTS_TO_RENDERER.show.playerState, ({state}) => {
            const showActive = state !== 'stopped';
            if (showActive !== this.state.showActive) {
                this.setState({showActive});
            }
        });
    }

    public componentWillUnmount() {
        super.componentWillUnmount();
        this.stopListening.forEach((stop) => stop());
    }

    public render() {
        const {coil, config, connectionStatus, level, ud3State} = this.props;
        const {capture, dockSize, pianoActive, showActive} = this.state;
        const phase = getCoilPhase(connectionStatus, ud3State);
        // Nothing counts as open while the tools are folded away, so panels neither draw nor keep
        // listening for keys that are not meant for them.
        const openTool = dockSize === 'closed' ? undefined : this.state.tool;
        const disabled = !this.props.allowInteraction;
        const ordered = applyOrder(TOOLS, toolOrder.value);
        // With several coils the show is in the tab for all of them
        const tools = ordered.filter((tool) => tool.key !== Tool.show || level === 'combined');
        const folded = foldedBars.value;
        return (
            // The bars are only hidden, they have to keep track of the coil
            <div className={['fx-coil foldable', ...folded.map((bar) => 'no-' + bar)].join(' ')}>
                <MenuBar
                    title={this.props.coilName || tr('Unknown UD3')}
                    phase={phase}
                    connectionStatus={connectionStatus}
                    ttConfig={this.props.ttConfig}
                    level={{level, coil, state: ud3State}}
                    returnToConnect={this.props.returnToConnect}
                    darkMode={config.darkMode}
                    setDarkMode={this.props.setDarkMode}
                />
                <BarFold bar={'top'}/>
                <div className={'fx-body'}>
                    <Sliders
                        disabled={disabled}
                        phase={phase}
                        level={{level, coil, ud3State}}
                    />
                    <BarFold bar={'left'}/>
                    <main className={'fx-stage'}>
                        <div className={'fx-scope-area' + (dockSize === 'full' ? ' gone' : '')}>
                            <Oscilloscope coil={coil} voltagePhases={config.voltagePhases}/>
                        </div>
                        <ToolDock
                            tools={tools.map((tool) => ({
                                ...tool,
                                active: (tool.key === Tool.piano && pianoActive) ||
                                    (tool.key === Tool.show && showActive),
                                name: tr(tool.name),
                            }))}
                            selected={this.state.tool}
                            select={(tool) => this.setState((old) => (
                                {dockSize: old.dockSize === 'closed' ? 'normal' : old.dockSize, tool}
                            ))}
                            move={(key, target, after) => {
                                const names = ordered.filter((tool) => tool.key !== key).map((tool) => tool.name);
                                const nameOf = (k: Tool) => TOOLS.find((tool) => tool.key === k).name;
                                names.splice(names.indexOf(nameOf(target)) + (after ? 1 : 0), 0, nameOf(key));
                                toolOrder.set(names);
                            }}
                            extra={folded.includes('left') && <KillButton level={{level, coil}} disabled={disabled}/>}
                            size={dockSize}
                            setSize={(newSize) => this.setState({dockSize: newSize})}
                        >
                            <Terminal disabled={disabled} coil={coil} visible={openTool === Tool.terminal}/>
                            {openTool === Tool.midi_playlist && <MidiPlaylistPanel disabled={disabled}/>}
                            {openTool === Tool.show && level === 'combined' && <ShowPanel
                                coil={coil}
                                coils={[coil]}
                                disabled={disabled}
                                getSliders={() => this.sliders}
                                setCapture={(capture) => this.setState({capture})}
                            />}
                            {openTool === Tool.equalizer && <EqualizerPanel coil={coil}/>}
                            {openTool === Tool.video && <VideoPanel config={config} coil={coil}/>}
                            <PianoPanel
                                coil={coil}
                                multicoil={level === 'single-coil'}
                                midiEnabled={config.advancedOptions.enableMIDIInput}
                                disabled={disabled}
                                active={pianoActive || capture !== undefined}
                                capture={capture}
                                setActive={(newActive) => {
                                    pianoSettings.active.set(newActive);
                                    this.setState({pianoActive: newActive});
                                }}
                                visible={openTool === Tool.piano}
                                autonomousPresets={config.autonomousPresets}
                            />
                            {openTool === Tool.frequency && <FrequencyScopePanel coil={coil}/>}
                            <GDTPanel coil={coil} visible={openTool === Tool.gdt}/>
                            {openTool === Tool.debug && <TelemetryDebugPanel coil={coil}/>}
                        </ToolDock>
                    </main>
                    <BarFold bar={'right'}/>
                    <Gauges coil={coil}/>
                </div>
                <Toasts {...this.props.toasts}/>
            </div>
        );
    }
}
