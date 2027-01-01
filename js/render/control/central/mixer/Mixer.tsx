import React from "react";
import {tr} from "../../../../common/i18n";
import {IPC_CONSTANTS_TO_MAIN} from "../../../../common/IPCConstantsToMain";
import {FaderID, IPC_CONSTANTS_TO_RENDERER, SongListData} from "../../../../common/IPCConstantsToRenderer";
import {
    AllFaders,
    DEFAULT_MIXER_LAYER,
    DEFAULT_VOLUME,
    FaderData,
    MixerLayer,
    VolumeUpdate,
} from "../../../../common/MixerTypes";
import {TTConfig} from "../../../../common/TTConfig";
import {processIPC} from "../../../ipc/IPCProvider";
import {TTComponent} from "../../../TTComponent";
import {CoilState} from "../../MainScreen";
import {InstrumentChoice, MixerColumn, MuteState} from "./MixerColumn";
import {Playlist} from "./Playlist";

export interface MixerProps {
    coils: CoilState[];
    ttConfig: TTConfig;
    availablePrograms: string[];
}

interface MixerState {
    faders: AllFaders;
    currentLayer: MixerLayer | 'songList';
    songList?: SongListData;
}

export class Mixer extends TTComponent<MixerProps, MixerState> {
    public constructor(props: MixerProps) {
        super(props);
        this.state = {
            currentLayer: DEFAULT_MIXER_LAYER,
            faders: {
                masterVolumePercent: DEFAULT_VOLUME.volumePercent,
                specificFaders: [],
            },
        };
    }

    public componentDidMount() {
        this.addIPCListener(
            IPC_CONSTANTS_TO_RENDERER.centralTab.setMixerLayer,
            ([layer, faders]) => this.setState({currentLayer: layer, faders}),
        );
        this.addIPCListener(IPC_CONSTANTS_TO_RENDERER.centralTab.setSongList, (songList) => this.setState({songList}));
    }

    public render() {
        const showSongs = this.state.currentLayer === 'songList';
        return <section className={'fx-card fx-mixer'} aria-label={tr('Mixer')}>
            <div className={'fx-mixer-layers'} role={'group'} aria-label={tr('Mixer view')}>
                {this.state.songList && this.makeLayerButton('songList', tr('Song list'))}
                {this.makeLayerButton('coilMaster', tr('By coil'))}
                {this.makeLayerButton('voiceMaster', tr('By channel'))}
                {this.props.coils.map((coil) => this.makeLayerButton(coil.id, coil.name || tr('Unknown')))}
            </div>
            {showSongs ?
                <Playlist {...this.state.songList}/> :
                <div className={'fx-mixer-strips'}>
                    {this.state.faders.specificFaders.map((state, i) => (
                        <React.Fragment key={i}>{this.makeFader(state, i)}</React.Fragment>
                    ))}
                </div>}
            <div className={'fx-mixer-master'}>
                {this.makeFader({
                    key: {},
                    title: tr('Master'),
                    volume: {volumePercent: this.state.faders.masterVolumePercent, muted: false},
                }, -1, false)}
            </div>
        </section>;
    }

    private setVolume(fader: FaderID, volume: VolumeUpdate) {
        if (fader >= 0) {
            this.setFaderState(fader, (oldState) => ({volume: {...oldState.volume, ...volume}}));
            processIPC.send(
                IPC_CONSTANTS_TO_MAIN.centralTab.setVolume,
                [this.state.faders.specificFaders[fader].key, volume],
            );
        } else if (volume.volumePercent !== undefined) {
            this.setState((old) => ({
                faders: {
                    masterVolumePercent: volume.volumePercent,
                    specificFaders: old.faders.specificFaders,
                },
            }));
            processIPC.send(IPC_CONSTANTS_TO_MAIN.centralTab.setVolume, [{}, volume]);
        }
    }

    private setFaderState(fader: FaderID, update: (old: Readonly<FaderData>) => Partial<FaderData>) {
        this.setState((oldState) => {
            const newFaders = [...oldState.faders.specificFaders];
            newFaders[fader] = {...newFaders[fader], ...update(newFaders[fader])};
            return {
                faders: {
                    masterVolumePercent: oldState.faders.masterVolumePercent,
                    specificFaders: newFaders,
                },
            };
        });
    }

    private setProgram(fader: FaderID, program: number) {
        this.setFaderState(fader, () => ({programID: program}));
        processIPC.send(IPC_CONSTANTS_TO_MAIN.centralTab.setMIDIProgramOverride, [fader, program]);
    }

    private makeFader(data: FaderData | undefined, id: FaderID, allowMute: boolean = true) {
        if (!data) {
            return <MixerColumn
                title={tr('Unavailable')}
                setValue={() => {}}
                value={0}
                mute={MuteState.audible}
                setMute={() => {}}
                disabled={true}
            />;
        }
        const programChoice: InstrumentChoice = data.programID !== undefined && {
            available: this.props.availablePrograms,
            currentChoice: data.programID,
            setValue: (val) => this.setProgram(id, val),
        };
        return <MixerColumn
            title={data.title}
            setValue={(volume) => this.setVolume(id, {volumePercent: volume})}
            value={data.volume.volumePercent}
            mute={allowMute ? (data.volume.muted ? MuteState.muted : MuteState.audible) : MuteState.unavailable}
            setMute={(state) => this.setVolume(id, {muted: state === MuteState.muted})}
            program={programChoice}
            muteSuffix={data.muteSuffix}
            disabled={false}
        />;
    }

    private makeLayerButton(layer: MixerLayer | 'songList', text: string) {
        return <button
            type={'button'}
            key={layer}
            aria-pressed={this.state.currentLayer === layer}
            onClick={() => {
                this.setState({currentLayer: layer});
                processIPC.send(IPC_CONSTANTS_TO_MAIN.centralTab.setMixerLayer, layer);
            }}
        >{text}</button>;
    }
}
