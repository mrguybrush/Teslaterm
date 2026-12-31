import {shell} from "electron";
import React from "react";
import {Button, Form, Modal, ProgressBar} from "react-bootstrap";
import {IPC_CONSTANTS_TO_MAIN} from "../../common/IPCConstantsToMain";
import {AvailableVersion, IPC_CONSTANTS_TO_RENDERER} from "../../common/IPCConstantsToRenderer";
import {SyncedUIConfig} from "../../common/UIConfig";
import {
    DEFAULT_SCOPE_BACKGROUND,
    DEFAULT_SCOPE_GRID_LINE,
    DEFAULT_SCOPE_LINE_WIDTH,
    DEFAULT_TRACE_COLORS,
} from "../control/scope/ScopeColors";
import {processIPC} from "../ipc/IPCProvider";
import {TTComponent} from "../TTComponent";
import {fillStyle} from "../ui/fill";

const REPOSITORY_URL = 'https://github.com/mrguybrush/Teslaterm';

export interface AppSettings {
    config: SyncedUIConfig;
    setDarkMode: (newVal: boolean) => void;
    setWindowSizeToCurrent: () => void;
    setSliderSize: (newVal: number) => void;
    setVoltagePhases: (newVal: number) => void;
    setScopeBackgroundColor: (newVal: string) => void;
    setScopeGridColor: (newVal: string) => void;
    setScopeLineWidth: (newVal: number) => void;
    setScopeTraceColors: (newVal: string[]) => void;
}

export interface SettingsDialogProps extends AppSettings {
    shown: boolean;
    close: () => any;
}

type Page = 'Display' | 'Scope' | 'Updates' | 'Simulation';
const PAGES: Page[] = ['Display', 'Scope', 'Updates', 'Simulation'];

interface UpdateState {
    updateCheckMessage?: string;
    updateCheckIsError: boolean;
    updateAvailable: boolean;
    updateReleaseNotes?: string;
    updateDownloadProgress?: number;
}

interface SettingsDialogState extends UpdateState {
    page: Page;
    windowSizeJustSaved: boolean;
    availableVersions?: AvailableVersion[];
    selectedVersionTag?: string;
    simulatedCoilCount: number;
}

const NO_UPDATE_INFO: UpdateState = {
    updateAvailable: false,
    updateCheckIsError: false,
    updateCheckMessage: undefined,
    updateDownloadProgress: undefined,
    updateReleaseNotes: undefined,
};

// The changelog is otherwise plain text - this just makes any URL that happens to appear in it
// (e.g. a stray "Full Changelog" compare link) clickable instead of dead text in a <pre>.
function renderWithLinks(text: string): React.ReactNode[] {
    return text.split(/(https?:\/\/\S+)/).map((part, i) => i % 2 === 1 ? <ExternalLink key={i} url={part}/> : part);
}

function ExternalLink({children, url}: { children?: React.ReactNode, url: string }) {
    return <a
        href={url}
        onClick={(ev) => {
            ev.preventDefault();
            shell.openExternal(url);
        }}
    >{children || url}</a>;
}

function Setting({children, hint, label}: { children: React.ReactNode, hint?: string, label: string }) {
    return <div className={'fx-setting'}>
        <div>
            <b>{label}</b>
            {hint && <p>{hint}</p>}
        </div>
        <div className={'fx-setting-control'}>{children}</div>
    </div>;
}

export class SettingsDialog extends TTComponent<SettingsDialogProps, SettingsDialogState> {
    private windowSizeSavedTimeout: ReturnType<typeof setTimeout>;

    public constructor(props: SettingsDialogProps) {
        super(props);
        this.state = {...NO_UPDATE_INFO, page: 'Display', simulatedCoilCount: 2, windowSizeJustSaved: false};
    }

    public componentDidMount() {
        this.addIPCListener(IPC_CONSTANTS_TO_RENDERER.updateCheckStatus, (status) => {
            this.setState({
                updateAvailable: status.updateAvailable,
                updateCheckIsError: status.isError,
                updateCheckMessage: status.message,
                updateReleaseNotes: status.releaseNotes,
            });
        });
        this.addIPCListener(IPC_CONSTANTS_TO_RENDERER.updateDownloadProgress, (percent) => {
            this.setState({updateDownloadProgress: percent});
        });
        this.addIPCListener(IPC_CONSTANTS_TO_RENDERER.availableVersions, (versions) => {
            this.setState({availableVersions: versions, selectedVersionTag: versions[0]?.tag});
        });
    }

    public componentWillUnmount() {
        super.componentWillUnmount();
        clearTimeout(this.windowSizeSavedTimeout);
    }

    public render() {
        return <Modal show={this.props.shown} onHide={this.props.close} size={'lg'} centered>
            <Modal.Header closeButton><Modal.Title>Settings</Modal.Title></Modal.Header>
            <Modal.Body className={'fx-settings'}>
                <nav className={'fx-settings-nav'}>
                    {PAGES.map((page) => <button
                        type={'button'}
                        key={page}
                        aria-pressed={page === this.state.page}
                        onClick={() => this.setState({page})}
                    >{page}</button>)}
                </nav>
                <div className={'fx-settings-page'}>
                    {this.state.page === 'Display' && this.renderDisplay()}
                    {this.state.page === 'Scope' && this.renderScope()}
                    {this.state.page === 'Updates' && this.renderUpdates()}
                    {this.state.page === 'Simulation' && this.renderSimulation()}
                </div>
            </Modal.Body>
        </Modal>;
    }

    private renderDisplay() {
        const {config} = this.props;
        return <>
            <Setting label={'Theme'} hint={'Scope, terminal and other instruments stay dark in both.'}>
                <div className={'fx-seg'}>
                    <button type={'button'} aria-pressed={config.darkMode} onClick={() => this.props.setDarkMode(true)}>
                        Dark
                    </button>
                    <button type={'button'} aria-pressed={!config.darkMode} onClick={() => this.props.setDarkMode(false)}>
                        Light
                    </button>
                </div>
            </Setting>
            <Setting label={'Slider handle size'} hint={'Larger handles are easier to hit on a touch screen.'}>
                <input
                    type={'range'}
                    className={'tt-slider'}
                    aria-label={'Slider handle size'}
                    min={16}
                    max={60}
                    value={config.sliderSize}
                    style={fillStyle(config.sliderSize, 16, 60)}
                    onChange={(ev) => this.props.setSliderSize(ev.target.valueAsNumber)}
                />
                <span className={'fx-num'}>{config.sliderSize} px</span>
            </Setting>
            <Setting label={'Window size on start'} hint={'Uses the size the window has right now.'}>
                <Button variant={'secondary'} onClick={() => this.saveCurrentWindowSize()}>
                    {this.state.windowSizeJustSaved ? 'Saved' : 'Set current size as default'}
                </Button>
            </Setting>
            <p className={'fx-muted'}>
                TeslaTerm Flux is a redesigned edition of{' '}
                <ExternalLink url={REPOSITORY_URL}>Teslaterm on GitHub</ExternalLink>.
            </p>
        </>;
    }

    private renderScope() {
        const {config} = this.props;
        const setTraceColor = (index: number, color: string) => {
            const newColors = [...config.scopeTraceColors];
            newColors[index] = color;
            this.props.setScopeTraceColors(newColors);
        };
        const makeColor = (label: string, value: string, set: (color: string) => any) => <label key={label}>
            <Form.Control type={'color'} value={value} onChange={(ev) => set(ev.target.value)}/>
            {label}
        </label>;
        return <>
            <Setting label={'Voltage range'}>
                <Form.Select
                    aria-label={'Voltage range'}
                    value={config.voltagePhases}
                    onChange={(ev) => this.props.setVoltagePhases(Number(ev.target.value))}
                >
                    <option value={1}>1-phase (0-350V, 35V/div)</option>
                    <option value={3}>3-phase (0-600V, 60V/div)</option>
                </Form.Select>
            </Setting>
            <Setting label={'Line width'}>
                <Form.Control
                    type={'number'}
                    aria-label={'Line width'}
                    min={1}
                    max={6}
                    style={{width: '5em'}}
                    value={config.scopeLineWidth}
                    onChange={(ev) => this.props.setScopeLineWidth(Math.max(1, Math.min(6, Number(ev.target.value))))}
                />
                px
            </Setting>
            <div className={'fx-setting-colors'}>
                <b>Colors</b>
                <div>
                    {config.scopeTraceColors.map((color, i) => (
                        makeColor(`Trace ${i + 1}`, color, (newColor) => setTraceColor(i, newColor))
                    ))}
                    {makeColor('Background', config.scopeBackgroundColor, this.props.setScopeBackgroundColor)}
                    {makeColor('Grid', config.scopeGridColor, this.props.setScopeGridColor)}
                </div>
                <Button
                    variant={'secondary'}
                    size={'sm'}
                    onClick={() => {
                        this.props.setScopeBackgroundColor(DEFAULT_SCOPE_BACKGROUND);
                        this.props.setScopeGridColor(DEFAULT_SCOPE_GRID_LINE);
                        this.props.setScopeTraceColors(DEFAULT_TRACE_COLORS);
                        this.props.setScopeLineWidth(DEFAULT_SCOPE_LINE_WIDTH);
                    }}
                >
                    Reset scope colors and line width
                </Button>
            </div>
        </>;
    }

    private renderUpdates() {
        const {availableVersions, selectedVersionTag, updateDownloadProgress} = this.state;
        return <>
            <Setting label={'Newest version'}>
                <Button
                    onClick={() => {
                        this.setState(NO_UPDATE_INFO);
                        processIPC.send(IPC_CONSTANTS_TO_MAIN.checkForUpdates, undefined);
                    }}
                >
                    Check for updates
                </Button>
            </Setting>
            <Setting label={'Another version'} hint={'For going back to an earlier release.'}>
                {availableVersions && availableVersions.length > 0 ? <>
                    <Form.Select
                        aria-label={'Version'}
                        value={selectedVersionTag}
                        onChange={(ev) => this.setState({selectedVersionTag: ev.target.value})}
                    >
                        {availableVersions.map((v) => <option key={v.tag} value={v.tag}>{v.name} ({v.tag})</option>)}
                    </Form.Select>
                    <Button
                        variant={'secondary'}
                        disabled={!selectedVersionTag}
                        onClick={() => {
                            this.setState(NO_UPDATE_INFO);
                            processIPC.send(IPC_CONSTANTS_TO_MAIN.selectVersion, selectedVersionTag);
                        }}
                    >
                        Select
                    </Button>
                </> : <Button
                    variant={'secondary'}
                    onClick={() => processIPC.send(IPC_CONSTANTS_TO_MAIN.listAvailableVersions, undefined)}
                >
                    List versions
                </Button>}
            </Setting>
            {this.state.updateCheckMessage && <p
                role={'status'}
                style={{color: this.state.updateCheckIsError ? 'var(--danger)' : undefined}}
            >
                {this.state.updateCheckMessage}
            </p>}
            {this.state.updateAvailable && this.state.updateReleaseNotes && <pre className={'fx-release-notes'}>
                {renderWithLinks(this.state.updateReleaseNotes)}
            </pre>}
            {this.state.updateAvailable && <Button
                onClick={() => {
                    this.setState({updateAvailable: false, updateDownloadProgress: 0});
                    processIPC.send(IPC_CONSTANTS_TO_MAIN.downloadUpdate, undefined);
                }}
            >
                Download &amp; install
            </Button>}
            {updateDownloadProgress !== undefined && <ProgressBar
                now={updateDownloadProgress}
                label={`${updateDownloadProgress}%`}
                animated={updateDownloadProgress < 100}
            />}
        </>;
    }

    private renderSimulation() {
        return <Setting
            label={'Simulated coils'}
            hint={'Opens the control screen without hardware, for trying things out. Two or more show the multi-coil view.'}
        >
            <Form.Control
                type={'number'}
                aria-label={'Number of simulated coils'}
                min={1}
                max={8}
                style={{width: '5em'}}
                value={this.state.simulatedCoilCount}
                onChange={(ev) => this.setState({
                    simulatedCoilCount: Math.min(8, Math.max(1, parseInt(ev.target.value, 10) || 1)),
                })}
            />
            <Button
                onClick={() => processIPC.send(IPC_CONSTANTS_TO_MAIN.startSimulation, this.state.simulatedCoilCount)}
            >
                Start simulation
            </Button>
        </Setting>;
    }

    private saveCurrentWindowSize() {
        this.props.setWindowSizeToCurrent();
        clearTimeout(this.windowSizeSavedTimeout);
        this.setState({windowSizeJustSaved: true});
        this.windowSizeSavedTimeout = setTimeout(() => this.setState({windowSizeJustSaved: false}), 1200);
    }
}
