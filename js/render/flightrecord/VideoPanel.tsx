import React from "react";
import {Button, Form} from "react-bootstrap";
import {PencilSquare} from "react-bootstrap-icons";
import {pathToFileURL} from "url";
import {FlightSessionInfo} from "../../common/FlightRecorderTypes";
import {CoilID} from "../../common/constants";
import {tr} from "../../common/i18n";
import {getToMainIPCPerCoil, IPC_CONSTANTS_TO_MAIN} from "../../common/IPCConstantsToMain";
import {getToRenderIPCPerCoil, IPC_CONSTANTS_TO_RENDERER} from "../../common/IPCConstantsToRenderer";
import {SyncedUIConfig} from "../../common/UIConfig";
import {processIPC} from "../ipc/IPCProvider";
import {TTComponent} from "../TTComponent";
import {flightVideoRecorder} from "./VideoRecorder";
import {webcamManager} from "./WebcamManager";

export interface VideoPanelProps {
    config: SyncedUIConfig;
    coil: CoilID;
}

interface VideoPanelState {
    cameras: MediaDeviceInfo[];
    previewOn: boolean;
    // Video capture state, which can lag the session slightly while the camera opens.
    recording: boolean;
    // Whether a flight recording session is running at all.
    sessionActive: boolean;
    sessions: FlightSessionInfo[];
    playingVideoPath?: string;
    error?: string;
    // What to name the *next* recording - typed before hitting Record, since there's no session to
    // attach a name to yet at that point. Renaming an existing one (below) is a separate, later step.
    nextSessionName: string;
    renamingFilename?: string;
    renameDraft: string;
}

function sessionDisplayName(session: FlightSessionInfo): string {
    return session.name || formatDate(session.startIso);
}

function formatDate(iso: string): string {
    return new Date(iso).toLocaleString();
}

export class VideoPanel extends TTComponent<VideoPanelProps, VideoPanelState> {
    private readonly previewRef = React.createRef<HTMLVideoElement>();
    private unsubscribeStream?: () => void;
    private unsubscribeRecorder?: () => void;

    public constructor(props: VideoPanelProps) {
        super(props);
        this.state = {
            cameras: [],
            // The camera keeps running across tab switches, so a preview that was on before is
            // still on now - reflect the real state rather than assuming it starts off.
            previewOn: webcamManager.isActive(),
            recording: flightVideoRecorder.recording,
            nextSessionName: '',
            renameDraft: '',
            sessionActive: false,
            sessions: [],
        };
    }

    public componentDidMount() {
        this.unsubscribeStream = webcamManager.subscribe(() => {
            this.setState({previewOn: webcamManager.isActive()});
            this.attachPreview();
        });
        this.unsubscribeRecorder = flightVideoRecorder.subscribe(
            () => this.setState({recording: flightVideoRecorder.recording}),
        );
        this.addIPCListener(
            IPC_CONSTANTS_TO_RENDERER.flightRecorder.sessionList,
            (sessions) => this.setState({sessions}),
        );
        this.addIPCListener(
            getToRenderIPCPerCoil(this.props.coil).flightRecorderActive,
            (sessionActive) => {
                this.setState({sessionActive});
                if (!sessionActive) {
                    // Cleared once the recording that used it has actually finished, ready for the
                    // next one - clearing it the moment Record was pressed instead (as this used to)
                    // made the name look like it had been lost the second the session started,
                    // even though it was already saved by then.
                    this.setState({nextSessionName: ''});
                    // A session that just ended has a new video to list.
                    processIPC.send(IPC_CONSTANTS_TO_MAIN.flightRecorder.requestSessionList, undefined);
                }
            },
        );
        processIPC.send(IPC_CONSTANTS_TO_MAIN.flightRecorder.requestSessionList, undefined);
        // The panel is remounted on every tab switch, so it has to ask rather than assume a
        // recording started before it was open is not running.
        processIPC.send(getToMainIPCPerCoil(this.props.coil).flightRecorder.requestState, undefined);
        this.refreshCameras();
        this.attachPreview();
    }

    public componentWillUnmount() {
        super.componentWillUnmount();
        this.unsubscribeStream?.();
        this.unsubscribeRecorder?.();
        // Deliberately not releasing the camera here: leaving the tab must not interrupt a preview
        // the user switched on, and never a running recording. Only the explicit toggle releases.
    }

    public componentDidUpdate() {
        this.attachPreview();
    }

    public render(): React.ReactNode {
        return <div className={'tt-video-panel'}>
            <div className={'tt-video-panel-controls'}>
                {this.makeRecordingIndicator()}
                <Form.Control
                    size={'sm'}
                    className={'tt-video-session-name-input'}
                    placeholder={tr('Session name (optional)')}
                    disabled={this.state.sessionActive}
                    value={this.state.nextSessionName}
                    onChange={(ev) => this.setState({nextSessionName: ev.target.value})}
                />
                <Button
                    size={'sm'}
                    variant={'secondary'}
                    disabled={this.state.sessionActive}
                    onClick={() => processIPC.send(
                        getToMainIPCPerCoil(this.props.coil).flightRecorder.startRecording,
                        this.state.nextSessionName,
                    )}
                >
                    <span className={'fx-rec-dot'}/> {tr('Record')}
                </Button>
                <Button
                    size={'sm'}
                    variant={'secondary'}
                    disabled={!this.state.sessionActive}
                    onClick={() => processIPC.send(
                        getToMainIPCPerCoil(this.props.coil).flightRecorder.stopRecording, undefined,
                    )}
                >
                    {tr('Stop')}
                </Button>
                <Form.Check
                    type={'switch'}
                    id={'video-record-video'}
                    label={tr('Include webcam video')}
                    checked={this.props.config.recordVideo}
                    onChange={(ev) => processIPC.send(IPC_CONSTANTS_TO_MAIN.setRecordVideo, ev.target.checked)}
                />
                {this.makeCameraSelect()}
                <Button
                    size={'sm'}
                    variant={this.state.previewOn ? 'primary' : 'secondary'}
                    onClick={() => this.togglePreview()}
                >
                    {this.state.previewOn ? tr('Stop preview') : tr('Start preview')}
                </Button>
                {this.state.error && <span className={'tt-video-panel-error'}>{this.state.error}</span>}
            </div>
            <div className={'tt-video-panel-body'}>
                {this.makePreview()}
                {this.makeRecordingList()}
            </div>
        </div>;
    }

    private makeRecordingIndicator() {
        if (!this.state.sessionActive) {
            return <span className={'tt-video-idle'}>{tr('Not recording')}</span>;
        }
        return <span className={'tt-video-recording'}>
            <span className={'fx-lamp killed'}/>
            {this.state.recording ? tr('Recording + video') : tr('Recording')}
        </span>;
    }

    private makeCameraSelect() {
        return <Form.Select
            size={'sm'}
            aria-label={tr('Camera')}
            className={'tt-video-camera-select'}
            value={this.props.config.videoDeviceId}
            onChange={(ev) => this.selectCamera(ev.target.value)}
        >
            <option value={''}>{tr('Default camera')}</option>
            {this.state.cameras.map((camera, index) => (
                <option key={camera.deviceId} value={camera.deviceId}>
                    {camera.label || tr('Camera {number}', {number: index + 1})}
                </option>
            ))}
        </Form.Select>;
    }

    private makePreview() {
        return <div className={'tt-video-preview'}>
            <video
                ref={this.previewRef}
                className={'tt-video-preview-element'}
                autoPlay={true}
                playsInline={true}
                // Without this the preview would feed the microphone straight back to the speakers.
                muted={true}
            />
            {!this.state.previewOn &&
                <p className={'tt-video-preview-hint'}>{tr('Preview is off. Recording works either way.')}</p>}
        </div>;
    }

    private makeRecordingList() {
        const withVideo = this.state.sessions.filter((session) => session.videoPath);
        return <div className={'tt-video-list'}>
            <div className={'tt-video-list-header'}>
                {tr('Recorded videos ({count})', {count: withVideo.length})}
            </div>
            <div className={'tt-video-list-body'}>
                {withVideo.length === 0 && <p className={'tt-video-list-empty'}>{tr('No session videos yet.')}</p>}
                {withVideo.map((session) => (
                    <div className={'tt-video-list-row'} key={session.filename}>
                        {this.state.renamingFilename === session.filename
                            ? <Form.Control
                                size={'sm'}
                                className={'tt-video-list-name-input'}
                                autoFocus={true}
                                value={this.state.renameDraft}
                                onChange={(ev) => this.setState({renameDraft: ev.target.value})}
                                onBlur={() => this.commitRename(session.filename)}
                                onKeyDown={(ev) => {
                                    if (ev.key === 'Enter') {
                                        this.commitRename(session.filename);
                                    } else if (ev.key === 'Escape') {
                                        this.setState({renamingFilename: undefined});
                                    }
                                }}
                            />
                            : <span
                                className={'tt-video-list-name'}
                                title={tr('Click to rename')}
                                onClick={() => this.startRename(session)}
                            >
                                {sessionDisplayName(session)} <PencilSquare className={'tt-video-list-rename-icon'}/>
                            </span>}
                        <Button
                            size={'sm'}
                            variant={this.state.playingVideoPath === session.videoPath ? 'primary' : 'secondary'}
                            onClick={() => this.setState({playingVideoPath: session.videoPath})}
                        >
                            {tr('Play')}
                        </Button>
                    </div>
                ))}
            </div>
            {this.state.playingVideoPath && <video
                className={'tt-video-playback'}
                src={pathToFileURL(this.state.playingVideoPath).toString()}
                controls={true}
                autoPlay={true}
            />}
        </div>;
    }

    private startRename(session: FlightSessionInfo) {
        this.setState({renameDraft: session.name || '', renamingFilename: session.filename});
    }

    private commitRename(filename: string) {
        // A blur right after Enter's own commit (or after Escape) would otherwise fire a second,
        // redundant rename - only actually commit while still in renaming mode for this row.
        if (this.state.renamingFilename !== filename) {
            return;
        }
        processIPC.send(
            IPC_CONSTANTS_TO_MAIN.flightRecorder.renameSession,
            {filename, name: this.state.renameDraft},
        );
        this.setState({renamingFilename: undefined});
    }

    private async refreshCameras() {
        try {
            this.setState({cameras: await webcamManager.listCameras()});
        } catch (e) {
            console.error('Listing cameras', e);
        }
    }

    private async selectCamera(deviceId: string) {
        processIPC.send(IPC_CONSTANTS_TO_MAIN.setVideoDeviceId, deviceId);
        try {
            await webcamManager.setDeviceId(deviceId);
        } catch (e) {
            this.setState({error: tr('Could not switch camera: {error}', {error: e?.message || e})});
        }
    }

    private async togglePreview() {
        if (this.state.previewOn) {
            webcamManager.release('preview');
            this.setState({error: undefined});
            return;
        }
        try {
            await webcamManager.acquire('preview');
            this.setState({error: undefined});
            // Labels are only exposed once camera permission has been granted, so the list is
            // worth rebuilding now that it has been.
            await this.refreshCameras();
        } catch (e) {
            this.setState({error: tr('Could not open the camera: {error}', {error: e?.message || e})});
        }
    }

    private attachPreview() {
        const video = this.previewRef.current;
        if (!video) {
            return;
        }
        const stream = webcamManager.getStream();
        if (video.srcObject !== (stream || null)) {
            video.srcObject = stream || null;
        }
    }
}
