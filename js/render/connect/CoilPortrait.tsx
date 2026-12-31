import React from "react";

export interface CoilPortraitProps {
    // Longer and more frequent streamers, used while a connection is being made
    excited: boolean;
}

interface Point {
    x: number;
    y: number;
}

interface Streamer {
    paths: Point[][];
    // Timestamps in ms
    born: number;
    dies: number;
}

interface Geometry {
    cx: number;
    floor: number;
    unit: number;
    toroidY: number;
    toroidR: number;
    toroidH: number;
}

const FRAME_MS = 1000 / 24;

function measure(width: number, height: number): Geometry {
    const unit = Math.min(height, width * 1.45);
    const floor = height * .5 + unit * .375;
    return {
        cx: width / 2,
        floor,
        toroidH: unit * .062,
        toroidR: unit * .158,
        toroidY: floor - unit * .47,
        unit,
    };
}

function copper(ctx: CanvasRenderingContext2D, x0: number, x1: number) {
    const gradient = ctx.createLinearGradient(x0, 0, x1, 0);
    gradient.addColorStop(0, '#4a2510');
    gradient.addColorStop(.2, '#a55a27');
    gradient.addColorStop(.34, '#ffd9b8');
    gradient.addColorStop(.46, '#df8b4e');
    gradient.addColorStop(.8, '#7d3f19');
    gradient.addColorStop(1, '#351a0b');
    return gradient;
}

/** Everything that does not move: base, primary, secondary and toroid. */
function drawCoil(ctx: CanvasRenderingContext2D, g: Geometry) {
    const {cx, floor, toroidH, toroidR, toroidY, unit} = g;
    const coilR = unit * .05;
    const coilTop = toroidY;
    const coilBottom = floor - unit * .055;
    const flat = .17;

    // Primary: a flat spiral of tube. The halves behind the secondary come first.
    const primaryTurns = 5;
    const primaryFlat = .29;
    const tube = unit * .006;

    // Base plate and its feet
    ctx.fillStyle = '#1b2422';
    ctx.beginPath();
    ctx.ellipse(cx, floor + unit * .012, unit * .235, unit * .235 * primaryFlat, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#26322f';
    ctx.beginPath();
    ctx.ellipse(cx, floor, unit * .235, unit * .235 * primaryFlat, 0, 0, Math.PI * 2);
    ctx.fill();

    const primaryHalf = (from: number, to: number) => {
        for (let i = 0; i < primaryTurns; ++i) {
            const r = unit * (.084 + i * .029);
            // Shadow on the base below first, so that the turns read as separate tubes
            for (const [offset, color] of [[tube * 1.1, '#121817'], [0, copper(ctx, cx - r, cx + r)]] as const) {
                ctx.lineWidth = tube;
                ctx.strokeStyle = color;
                ctx.beginPath();
                ctx.ellipse(cx, floor - unit * .02 + offset, r, r * primaryFlat, 0, from, to);
                ctx.stroke();
            }
        }
    };
    primaryHalf(Math.PI, Math.PI * 2);

    // Secondary: one arc per turn over a dark former
    const former = ctx.createLinearGradient(cx - coilR, 0, cx + coilR, 0);
    former.addColorStop(0, '#130a05');
    former.addColorStop(.36, '#57300f');
    former.addColorStop(1, '#0d0704');
    ctx.fillStyle = former;
    ctx.fillRect(cx - coilR, coilTop, coilR * 2, coilBottom - coilTop);
    ctx.strokeStyle = copper(ctx, cx - coilR, cx + coilR);
    ctx.lineWidth = 1.5;
    for (let y = coilTop; y <= coilBottom; y += 2.6) {
        ctx.beginPath();
        ctx.ellipse(cx, y, coilR, coilR * flat, 0, 0, Math.PI);
        ctx.stroke();
    }
    primaryHalf(0, Math.PI);

    // Toroid of ribbed aluminium duct
    const top = toroidY - toroidH;
    const metal = ctx.createLinearGradient(0, top, 0, toroidY + toroidH);
    metal.addColorStop(0, '#f3f8f6');
    metal.addColorStop(.28, '#aebab5');
    metal.addColorStop(.56, '#5b6864');
    metal.addColorStop(.82, '#2b3431');
    metal.addColorStop(1, '#6d5546');
    ctx.fillStyle = metal;
    ctx.beginPath();
    ctx.roundRect(cx - toroidR, top, toroidR * 2, toroidH * 2, toroidH);
    ctx.fill();
    ctx.save();
    ctx.clip();
    ctx.lineWidth = 1;
    const ribs = 46;
    for (let i = 1; i < ribs; ++i) {
        const x = cx - Math.cos(Math.PI * i / ribs) * toroidR;
        const bulge = (x - cx) / toroidR * toroidH * .5;
        ctx.strokeStyle = i % 2 ? 'rgba(8, 14, 12, .34)' : 'rgba(255, 255, 255, .13)';
        ctx.beginPath();
        ctx.moveTo(x - bulge, top);
        ctx.quadraticCurveTo(x + bulge, toroidY, x - bulge, toroidY + toroidH);
        ctx.stroke();
    }
    ctx.restore();

    // Breakout point
    ctx.strokeStyle = '#cdd7d3';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(cx + toroidR * .62, top + 3);
    ctx.lineTo(cx + toroidR * .7, top - toroidH * .8);
    ctx.stroke();
}

function growStreamer(start: Point, angle: number, length: number, paths: Point[][], depth = 0) {
    const path = [start];
    let {x, y} = start;
    let heading = angle;
    const step = 5 + Math.random() * 3;
    for (let travelled = 0; travelled < length; travelled += step) {
        heading += (Math.random() - .5) * 1.15;
        // Pulled back towards its general direction, so it wanders without curling up
        heading += (angle - heading) * .24;
        x += Math.cos(heading) * step;
        y += Math.sin(heading) * step;
        path.push({x, y});
        if (depth < 3 && Math.random() < .07) {
            const side = Math.random() < .5 ? -1 : 1;
            growStreamer(
                {x, y}, heading + side * (.35 + Math.random() * .6), (length - travelled) * .6, paths, depth + 1,
            );
        }
    }
    paths.push(path);
}

function drawStreamer(ctx: CanvasRenderingContext2D, streamer: Streamer, alpha: number) {
    // Wide and faint to narrow and bright. Cheaper than a blur, and looks the same on a dark ground.
    for (const [width, color, strength] of [
        [11, '146, 124, 255', .07], [4.5, '168, 150, 255', .2], [1.4, '240, 236, 255', .95],
    ] as Array<[number, string, number]>) {
        ctx.lineWidth = width;
        ctx.strokeStyle = `rgba(${color}, ${strength * alpha})`;
        ctx.beginPath();
        for (const path of streamer.paths) {
            ctx.moveTo(path[0].x, path[0].y);
            for (const point of path) {
                ctx.lineTo(point.x, point.y);
            }
        }
        ctx.stroke();
    }
}

/** The running coil on the connect screen. Purely decorative. */
export class CoilPortrait extends React.Component<CoilPortraitProps, {}> {
    private readonly canvasRef = React.createRef<HTMLCanvasElement>();
    private observer: ResizeObserver;
    private frame: number;
    private lastFrame = 0;
    private nextStrike = 0;
    private coil: HTMLCanvasElement;
    private geometry: Geometry;
    private streamers: Streamer[] = [];

    public componentDidMount() {
        this.observer = new ResizeObserver(() => this.resize());
        this.observer.observe(this.canvasRef.current);
        if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
            return;
        }
        const tick = (now: number) => {
            this.frame = requestAnimationFrame(tick);
            if (now - this.lastFrame >= FRAME_MS && this.geometry) {
                this.lastFrame = now;
                this.advance(now);
                this.draw(now);
            }
        };
        this.frame = requestAnimationFrame(tick);
    }

    public componentWillUnmount() {
        this.observer.disconnect();
        cancelAnimationFrame(this.frame);
    }

    public render() {
        return <canvas ref={this.canvasRef} className={'fx-portrait'} aria-hidden={true}/>;
    }

    private resize() {
        const canvas = this.canvasRef.current;
        const width = canvas.offsetWidth;
        const height = canvas.offsetHeight;
        if (width < 10 || height < 10) {
            this.geometry = undefined;
            return;
        }
        const scale = window.devicePixelRatio || 1;
        for (const target of [canvas, this.coil = document.createElement('canvas')]) {
            target.width = width * scale;
            target.height = height * scale;
            target.getContext('2d').scale(scale, scale);
        }
        this.geometry = measure(width, height);
        drawCoil(this.coil.getContext('2d'), this.geometry);
        // One settled discharge to start with; with reduced motion it is also the only one
        this.streamers = [];
        this.strike(performance.now(), 900);
        this.strike(performance.now(), 900);
        this.draw(performance.now());
    }

    private strike(now: number, lifeMs: number) {
        const {cx, toroidH, toroidR, toroidY, unit} = this.geometry;
        const paths: Point[][] = [];
        if (Math.random() < .55) {
            const tip = {x: cx + toroidR * .7, y: toroidY - toroidH * 1.8};
            growStreamer(tip, -Math.PI * (.2 + Math.random() * .4), unit * (.16 + Math.random() * .2), paths);
        } else {
            const side = Math.random() < .5 ? -1 : 1;
            const start = {x: cx + side * toroidR * (.9 + Math.random() * .1), y: toroidY - toroidH * Math.random() * .6};
            const angle = side > 0 ? -Math.random() * .7 : Math.PI + Math.random() * .7;
            growStreamer(start, angle, unit * (.1 + Math.random() * .2), paths);
        }
        this.streamers.push({born: now, dies: now + lifeMs, paths});
    }

    private advance(now: number) {
        this.streamers = this.streamers.filter((streamer) => streamer.dies > now);
        if (now >= this.nextStrike) {
            // Bursts with pauses in between, as if playing a slow rhythm
            this.strike(now, 90 + Math.random() * 130);
            const pause = this.props.excited ? .02 : .06;
            this.nextStrike = now + (Math.random() < pause ? 500 + Math.random() * 700 : 40 + Math.random() * 90);
        }
    }

    private draw(now: number) {
        const canvas = this.canvasRef.current;
        const ctx = canvas.getContext('2d');
        const {cx, toroidY, unit} = this.geometry;
        const width = canvas.offsetWidth;
        const height = canvas.offsetHeight;
        ctx.globalCompositeOperation = 'source-over';
        ctx.clearRect(0, 0, width, height);
        if (this.streamers.length > 0) {
            const glow = ctx.createRadialGradient(cx, toroidY, 0, cx, toroidY, unit * .5);
            glow.addColorStop(0, 'rgba(142, 124, 240, .2)');
            glow.addColorStop(1, 'rgba(142, 124, 240, 0)');
            ctx.fillStyle = glow;
            ctx.fillRect(0, 0, width, height);
        }
        ctx.drawImage(this.coil, 0, 0, width, height);
        ctx.globalCompositeOperation = 'lighter';
        ctx.lineJoin = 'round';
        for (const streamer of this.streamers) {
            const age = (now - streamer.born) / (streamer.dies - streamer.born);
            drawStreamer(ctx, streamer, Math.max(0, 1 - age * age));
        }
    }
}
