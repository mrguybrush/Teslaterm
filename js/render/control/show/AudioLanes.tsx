import React from "react";
import {Button} from "react-bootstrap";
import {Trash} from "react-bootstrap-icons";
import {tr} from "../../../common/i18n";
import {AudioClip, AudioTrack, blockEnd, MIN_BLOCK_SECONDS, roundTime} from "../../../common/ShowTypes";
import {getAudio, PEAKS_PER_SECOND} from "../../audio/ShowAudio";
import {SimpleSlider} from "../sliders/SimpleSlider";
import {snap} from "./ShowEditing";
import {formatTime, songName} from "./ShowFormat";
import {TimeField} from "./TimeField";

const SNAP_PX = 8;

const paths = new WeakMap<number[], string>();

function wavePath(peaks: number[]) {
    if (!paths.has(peaks)) {
        const x = (i: number) => (i / PEAKS_PER_SECOND).toFixed(2);
        const top = peaks.map((peak, i) => `L${x(i)} ${(50 - Math.max(.5, peak * 48)).toFixed(1)}`);
        const bottom = peaks.map((peak, i) => `L${x(i)} ${(50 + Math.max(.5, peak * 48)).toFixed(1)}`).reverse();
        paths.set(peaks, `M0 50${top.join('')}${bottom.join('')}Z`);
    }
    return paths.get(peaks);
}

export interface AudioLanesProps {
    tracks: AudioTrack[];
    height: number;
    scale: number;
    selectedID?: string;
    // Times which a dragged clip sticks to
    snapTimes: () => number[];
    select: (id: string) => any;
    // All changes with the same key belong to one drag
    change: (tracks: AudioTrack[], key?: string) => any;
}

/** Replaces one clip, or removes it. A track without clips goes with it. */
export function changeClip(tracks: AudioTrack[], id: string, clip?: AudioClip): AudioTrack[] {
    return tracks
        .map((track) => ({...track, clips: track.clips
            .map((other) => other.id === id ? clip : other)
            .filter((other) => other !== undefined)}))
        .filter((track) => track.clips.length > 0);
}

interface Drag {
    part: 'start' | 'end' | 'all';
    clip: AudioClip;
    tracks: AudioTrack[];
    startX: number;
    startY: number;
    // The other track it is over, and where it would start there
    to?: number;
    start?: number;
    key: string;
}

/** The audio tracks below those of the coil */
export class AudioLanes extends React.Component<AudioLanesProps, { dropTrack?: number }> {
    public state: { dropTrack?: number } = {};
    private drag?: Drag;
    private dragCount = 0;

    public render() {
        const {height, tracks} = this.props;
        return <>{tracks.map((track, index) => {
            const muteLabel = tr(track.muted ? 'Unmute' : 'Mute');
            return <div
                key={track.id}
                data-audio={index}
                className={'fx-show-track audio' + (track.muted ? ' muted' : '') +
                    (index === this.state.dropTrack ? ' drop' : '')}
                style={{flex: `0 0 ${height}px`}}
                onPointerDown={(ev) => ev.target === ev.currentTarget && this.props.select(undefined)}
            >
                <div className={'fx-show-track-head'}>
                    <span className={'name'}>{tr('Audio {number}', {number: index + 1})}</span>
                    <button
                        type={'button'}
                        className={'mute'}
                        aria-pressed={!!track.muted}
                        title={muteLabel}
                        aria-label={muteLabel}
                        onClick={() => this.props.change(tracks.map(
                            (other) => other === track ? {...other, muted: !other.muted} : other,
                        ))}
                    >M</button>
                </div>
                {track.clips.map((clip) => this.renderClip(clip))}
            </div>;
        })}</>;
    }

    private renderClip(clip: AudioClip) {
        const {scale, selectedID} = this.props;
        const data = getAudio(clip.filename);
        const missing = data !== undefined && !data.url;
        const title = songName(clip.filename);
        return <div
            key={clip.id}
            className={'fx-show-block audio' + (missing ? ' missing' : '')}
            role={'button'}
            tabIndex={0}
            aria-pressed={clip.id === selectedID}
            aria-label={`${title}, ${formatTime(clip.start, 1)}`}
            title={title}
            style={{left: clip.start * scale, width: Math.max(4, clip.duration * scale)}}
            {...this.dragHandlers(clip, 'all')}
        >
            {data && <svg
                className={'fx-show-wave'}
                viewBox={`${clip.offset} 0 ${clip.duration} 100`}
                preserveAspectRatio={'none'}
                style={{opacity: .35 + .65 * clip.volume}}
            ><path d={wavePath(data.peaks)}/></svg>}
            <span className={'fx-show-block-title'}>{title}</span>
            <span className={'fx-show-block-details'}>
                {missing ? tr('File is missing') : data ? '' : tr('Loading...')}
            </span>
            <i className={'fx-show-edge'} {...this.dragHandlers(clip, 'start')}/>
            <i className={'fx-show-edge end'} {...this.dragHandlers(clip, 'end')}/>
        </div>;
    }

    private dragHandlers(clip: AudioClip, part: Drag['part']) {
        return {
            onPointerDown: (ev: React.PointerEvent<HTMLElement>) => {
                if (ev.button !== 0) {
                    return;
                }
                ev.stopPropagation();
                ev.currentTarget.setPointerCapture(ev.pointerId);
                this.props.select(clip.id);
                this.drag = {
                    clip, key: 'audio-drag' + (++this.dragCount), part, startX: ev.clientX, startY: ev.clientY,
                    tracks: this.props.tracks,
                };
            },
            onPointerMove: (ev: React.PointerEvent<HTMLElement>) => {
                if (this.drag && ev.currentTarget.hasPointerCapture(ev.pointerId)) {
                    ev.stopPropagation();
                    this.onDrag(ev.clientX, ev.clientY, ev.altKey);
                }
            },
            onPointerUp: () => {
                if (this.drag?.to !== undefined) {
                    this.transfer(this.drag);
                }
                this.drag = undefined;
                this.setState({dropTrack: undefined});
            },
            onPointerCancel: () => {
                this.drag = undefined;
                this.setState({dropTrack: undefined});
            },
        };
    }

    // Behind whatever is in the way there
    private transfer({clip, key, start, to, tracks}: Drag) {
        const target = tracks[to];
        let at = start;
        for (const other of target.clips) {
            if (other.start < at + clip.duration && blockEnd(other) > at) {
                at = blockEnd(other);
            }
        }
        const clips = [...target.clips, {...clip, start: roundTime(at)}].sort((a, b) => a.start - b.start);
        this.props.change(changeClip(
            tracks.map((track) => track === target ? {...track, clips} : {
                ...track, clips: track.clips.filter(({id}) => id !== clip.id),
            }),
            // Only drops tracks which have become empty
            '',
        ), key);
    }

    private onDrag(x: number, y: number, free: boolean) {
        const {clip, key, part, startX, tracks} = this.drag;
        if (Math.hypot(x - startX, y - this.drag.startY) < 3) {
            return;
        }
        const {scale} = this.props;
        const delta = (x - startX) / scale;
        const targets = free ? [] : this.props.snapTimes();
        const stick = (time: number) => snap(time, targets, SNAP_PX / scale);
        // It stays between its neighbours
        const others = tracks.find((track) => track.clips.some(({id}) => id === clip.id)).clips
            .filter(({id}) => id !== clip.id);
        const min = Math.max(0, ...others.filter((other) => other.start < clip.start).map(blockEnd));
        const max = Math.min(Infinity, ...others.filter((other) => other.start > clip.start).map(({start}) => start));
        let {duration, offset, start} = clip;
        const row = part === 'all' ?
            document.elementsFromPoint(x, y).find((element) => element.hasAttribute('data-audio')) : undefined;
        const over = row && Number(row.getAttribute('data-audio'));
        const own = tracks.findIndex((track) => track.clips.some(({id}) => id === clip.id));
        this.drag.to = over === own ? undefined : over;
        if (this.drag.to !== this.state.dropTrack) {
            this.setState({dropTrack: this.drag.to});
        }
        if (this.drag.to !== undefined) {
            this.drag.start = roundTime(Math.max(0, stick(start + delta)));
            this.props.change(tracks, key);
            return;
        }
        if (part === 'all') {
            const shifted = stick(start + delta);
            const byEnd = stick(start + delta + duration) - duration;
            start = Math.max(min, Math.min(max - duration, shifted !== start + delta ? shifted : byEnd));
        } else if (part === 'start') {
            const wanted = Math.max(min, clip.start - clip.offset, Math.min(blockEnd(clip) - MIN_BLOCK_SECONDS,
                stick(start + delta)));
            offset += wanted - start;
            duration -= wanted - start;
            start = wanted;
        } else {
            const end = Math.min(max, clip.start + clip.fileDuration - clip.offset, stick(blockEnd(clip) + delta));
            duration = Math.max(MIN_BLOCK_SECONDS, end - start);
        }
        this.props.change(changeClip(tracks, clip.id, {
            ...clip, duration: roundTime(duration), offset: roundTime(offset), start: roundTime(start),
        }), key);
    }
}

/** The values of the selected clip */
export function AudioInspector({clip, move, change, remove}: {
    clip: AudioClip, move: (start: number) => any, change: (volume: number) => any, remove: () => any,
}) {
    return <section className={'fx-show-inspector'} aria-label={tr('Selected block')}>
        <div className={'fx-show-inspector-head'}>
            <b className={'audio'}>{songName(clip.filename)}</b>
            <TimeField label={tr('Start')} value={clip.start} onCommit={move}/>
            <Button size={'sm'} variant={'secondary'} onClick={remove}><Trash/> {tr('Delete block (Del)')}</Button>
        </div>
        <div className={'fx-show-values'}>
            <SimpleSlider
                title={tr('Volume of the speakers')}
                unit={'%'}
                value={Math.round(clip.volume * 100)}
                min={0}
                max={100}
                setValue={(value) => change(value / 100)}
                visuallyEnabled={true}
                disabled={false}
            >{tr('Audio only plays on this PC, never on the coil.')}</SimpleSlider>
        </div>
    </section>;
}
