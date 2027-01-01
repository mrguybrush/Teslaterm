import React from "react";
import {MusicVoices} from "../visualizer/MusicVoices";

export interface CoilPortraitProps {
    // Longer and more frequent streamers, used while a connection is being made
    excited: boolean;
    // If set the sparks follow it instead of appearing at random, and the coil leaves more room for them
    music?: MusicVoices;
}

interface Point {
    x: number;
    y: number;
}

// A short piece of a spark. The strength goes from 1 where it starts to 0 at the tips.
interface SparkPiece {
    from: Point;
    to: Point;
    strength: number;
}

// Drawn only once, blurring it again for every frame would take too long
interface SparkPicture {
    canvas: HTMLCanvasElement;
    left: number;
    top: number;
    width: number;
    height: number;
}

interface Streamer {
    // The threads go out before the haze does. White ones would turn gray otherwise.
    haze: SparkPicture;
    threads: SparkPicture;
    brightness: number;
    // Where it hits the ground, if it does
    impact?: Point;
    // Timestamps in ms
    born: number;
    dies: number;
}

interface Geometry {
    cx: number;
    // Screen height of the centre of the base plate, which everything stands on
    floor: number;
    unit: number;
}

const FRAME_MS = 1000 / 24;
// Music needs to be followed more closely than a decoration
const MUSIC_FRAME_MS = 1000 / 60;
const MAX_STREAMERS = 30;
// Blurring takes longest. In a large window nobody sees that there are fewer pixels.
const MAX_PICTURE_PIXELS = 190000;
// More at the same time do not look like more
const ENOUGH_STREAMERS = 9;
// Painting more than this for one frame would delay it
const MAX_NEW_STREAMERS = 2;
const MAX_PIECES = 1600;
// Being crooked, an arm reaches less far than it is long
const WANDERING = 1.15;
// From this many sparks at the same time each gets fewer arms, they would only merge into a white spot
const CROWDED = 6;
interface SparkLayer {
    // Sizes in pixels
    blur: number;
    color: string;
    opacity: number;
    width: number;
}

const HAZE_LAYERS: SparkLayer[] = [
    {blur: 7, color: '80, 85, 255', opacity: .5, width: 6},
    {blur: 1.8, color: '115, 130, 255', opacity: .75, width: 2.2},
];
const THREAD_LAYERS: SparkLayer[] = [{blur: .45, color: '222, 235, 255', opacity: .95, width: .9}];
// Only the brightest ones light up their surroundings and are overexposed in the middle
const FLASH_HAZE: SparkLayer = {blur: 15, color: '85, 105, 255', opacity: .5, width: 15};
const FLASH_THREAD: SparkLayer = {blur: 1.1, color: '230, 240, 255', opacity: .8, width: 2.4};
// Nothing in the haze is sharp, so it does not need many pixels
const HAZE_RESOLUTION = .4;
const FLASH_FROM = 1;
// Every now and then a spark hits the ground instead of ending in the air
const IMPACT_LIFE_MS = 340;
const IMPACT_BRIGHTNESS = 1.9;
// Pieces of about the same strength are drawn together
const SPARK_LEVELS = 4;
const TAU = Math.PI * 2;

// All sizes are shares of `unit`; heights are measured up from the base plate.
const PLATE_R = .245;
const PLATE_THICKNESS = .016;
const COIL_R = .058;
const PRIMARY_INNER_R = .125;
const PRIMARY_PITCH = .0255;
const PRIMARY_TURNS = 4;
const PRIMARY_TUBE = .0085;
// The supports keep the primary at this height
const PRIMARY_HEIGHT = .032;
// The secondary reaches into the toroid
const COIL_TOP = .462;
// The toroid is a stack of single tubes with space in between, widest in the middle
const TOROID_R = .202;
const TOROID_HEIGHT = .466;
const TOROID_TUBE = .0116;
const RING_PITCH = .0198;
// From the bottom to the top, as shares of TOROID_R
const RING_RADII = [.68, .85, .96, 1, .957, .85, .69];
const RINGS = RING_RADII.map((share, i) => ({
    height: TOROID_HEIGHT + (i - (RING_RADII.length - 1) / 2) * RING_PITCH,
    radius: TOROID_R * share,
}));
// The clear blocks between which the tubes are held
const HOLDER_AZIMUTHS = [.31 * Math.PI, .69 * Math.PI, 1.25 * Math.PI, 1.75 * Math.PI];
const HOLDER_INNER_R = .5 * TOROID_R;

function measure(width: number, height: number): Geometry {
    const unit = Math.min(height, width * 1.45);
    return {cx: width / 2, floor: height * .5 + unit * .33, unit};
}

function measureForMusic(width: number, height: number): Geometry {
    const unit = Math.min(height * .95, width * 1.2);
    // All sparks leave to the right, so the coil stands to the left and the tip of the wire in the middle. In a narrow
    // window the plate has to stay visible.
    const shift = Math.max(0, Math.min(unit * .36, width / 2 - unit * (PLATE_R + .02)));
    return {cx: width / 2 - shift, floor: height * .5 + unit * .41, unit};
}

/** How round a horizontal circle looks. The camera is slightly above the coil, so this shrinks with height. */
function flatness(height: number) {
    return (.61 - height) * .52;
}

/** Azimuths between 0 and pi are on the side facing the viewer. */
function place({cx, floor, unit}: Geometry, radius: number, azimuth: number, height: number): Point {
    return {
        x: cx + unit * radius * Math.cos(azimuth),
        y: floor + unit * (radius * Math.sin(azimuth) * flatness(height) - height),
    };
}

// The light comes from the left, hence the uneven steps
const LIT_FROM_LEFT = [0, .2, .34, .46, .8, 1];

function across(
    ctx: CanvasRenderingContext2D, {cx, unit}: Geometry, radius: number, colors: string[], stops = LIT_FROM_LEFT,
) {
    const gradient = ctx.createLinearGradient(cx - unit * radius, 0, cx + unit * radius, 0);
    stops.forEach((stop, i) => gradient.addColorStop(stop, colors[i]));
    return gradient;
}

const COPPER = ['#4a2510', '#a55a27', '#ffd9b8', '#df8b4e', '#7d3f19', '#351a0b'];
const COPPER_FAR = ['#351a0b', '#74401d', '#b9743f', '#98582c', '#552a11', '#281308'];

function disc(
    ctx: CanvasRenderingContext2D, g: Geometry, radius: number, height: number, fill: string | CanvasGradient,
) {
    const {x, y} = place(g, 0, 0, height);
    ctx.fillStyle = fill;
    ctx.beginPath();
    ctx.ellipse(x, y, g.unit * radius, g.unit * radius * flatness(height), 0, 0, TAU);
    ctx.fill();
}

/** A bent tube: dark edge, body, and a line of light along its upper side. */
function tube(
    ctx: CanvasRenderingContext2D, points: Point[], width: number,
    body: string | CanvasGradient, light: string | CanvasGradient,
) {
    const line = (lineWidth: number, style: string | CanvasGradient, lift: number) => {
        ctx.lineWidth = lineWidth;
        ctx.strokeStyle = style;
        ctx.beginPath();
        points.forEach(({x, y}) => ctx.lineTo(x, y - lift));
        ctx.stroke();
    };
    line(width, '#0a0e0d', 0);
    line(width * .8, body, 0);
    line(width * .24, light, width * .19);
}

function bend(
    g: Geometry, radiusAt: (azimuth: number) => number, height: number, from: number, to: number,
): Point[] {
    const steps = Math.ceil((to - from) * 24);
    return Array.from({length: steps + 1}, (_, i) => {
        const azimuth = from + (to - from) * i / steps;
        return place(g, radiusAt(azimuth), azimuth, height);
    });
}

function drawPlate(ctx: CanvasRenderingContext2D, g: Geometry) {
    disc(ctx, g, PLATE_R, -PLATE_THICKNESS, '#151c1a');
    const top = across(ctx, g, PLATE_R, ['#1d2725', '#2b3936', '#34443f', '#2c3a36', '#202a28', '#18201e']);
    disc(ctx, g, PLATE_R, 0, top);
    // Shadows of the primary, and where the secondary meets the plate
    ctx.strokeStyle = 'rgba(4, 8, 7, .5)';
    ctx.lineWidth = g.unit * PRIMARY_TUBE * 1.3;
    for (let i = 0; i < PRIMARY_TURNS; ++i) {
        const radius = g.unit * (PRIMARY_INNER_R + (i + .5) * PRIMARY_PITCH);
        ctx.beginPath();
        ctx.ellipse(g.cx, g.floor, radius, radius * flatness(0), 0, 0, TAU);
        ctx.stroke();
    }
    for (const spread of [.034, .024, .015]) {
        disc(ctx, g, COIL_R + spread, 0, 'rgba(3, 6, 5, .38)');
    }
}

/** One side of the primary, a spiral of copper tube resting on upright supports. */
function drawPrimary(ctx: CanvasRenderingContext2D, g: Geometry, near: boolean) {
    const outer = PRIMARY_INNER_R + PRIMARY_TURNS * PRIMARY_PITCH;
    const top = PRIMARY_HEIGHT - PRIMARY_TUBE * .3;
    for (let i = 0; i < 4; ++i) {
        const azimuth = (near ? 0 : Math.PI) + Math.PI * (i + .5) / 4;
        const corners = [
            place(g, PRIMARY_INNER_R - .012, azimuth, 0), place(g, outer + .008, azimuth, 0),
            place(g, outer + .008, azimuth, top), place(g, PRIMARY_INNER_R - .012, azimuth, top),
        ];
        ctx.beginPath();
        corners.forEach(({x, y}) => ctx.lineTo(x, y));
        ctx.closePath();
        ctx.fillStyle = near ? 'rgba(122, 150, 141, .34)' : 'rgba(96, 120, 112, .26)';
        ctx.fill();
        ctx.strokeStyle = near ? 'rgba(178, 205, 196, .75)' : 'rgba(140, 166, 157, .42)';
        ctx.lineWidth = Math.max(1, g.unit * .0022);
        ctx.stroke();
    }
    const body = across(ctx, g, outer, near ? COPPER : COPPER_FAR);
    const light = near ? 'rgba(255, 232, 210, .55)' : 'rgba(255, 214, 180, .22)';
    for (let i = 0; i < PRIMARY_TURNS; ++i) {
        const spiral = (azimuth: number) => PRIMARY_INNER_R + (i + azimuth / TAU) * PRIMARY_PITCH;
        const [from, to] = near ? [0, Math.PI] : [Math.PI, TAU];
        tube(ctx, bend(g, spiral, PRIMARY_HEIGHT, from, to), g.unit * PRIMARY_TUBE, body, light);
    }
    if (near) {
        // Both ends of the spiral are on the right, and go down through the plate
        for (const radius of [PRIMARY_INNER_R, outer]) {
            const lead = [PRIMARY_HEIGHT, 0].map((height) => place(g, radius, 0, height));
            disc(ctx, {...g, cx: lead[1].x, floor: lead[1].y}, PRIMARY_TUBE, 0, '#0a0e0d');
            tube(ctx, lead, g.unit * PRIMARY_TUBE, '#c0763f', 'rgba(255, 232, 210, .5)');
        }
    }
}

function drawSecondary(ctx: CanvasRenderingContext2D, g: Geometry) {
    const {cx, unit} = g;
    const radius = unit * COIL_R;
    const cylinder = (r: number, from: number, to: number, fill: string | CanvasGradient) => {
        const low = place(g, 0, 0, from).y;
        const high = place(g, 0, 0, to).y;
        ctx.fillStyle = fill;
        ctx.beginPath();
        ctx.ellipse(cx, high, unit * r, unit * r * flatness(to), 0, Math.PI, TAU);
        ctx.ellipse(cx, low, unit * r, unit * r * flatness(from), 0, 0, Math.PI);
        ctx.fill();
    };
    const plastic = across(ctx, g, COIL_R, ['#1c2422', '#4a5a55', '#8b9d97', '#5f706a', '#2e3936', '#161c1a']);
    // Foot, the bare end of the former, then the winding
    cylinder(COIL_R + .011, 0, .007, plastic);
    cylinder(COIL_R, .007, COIL_TOP, plastic);
    const windingFrom = .02;
    const windingTo = COIL_TOP - .01;
    cylinder(COIL_R, windingFrom, windingTo, across(
        ctx, g, COIL_R, ['#130a05', '#3a1f0c', '#57300f', '#43240d', '#1f1107', '#0d0704'],
    ));
    ctx.strokeStyle = across(ctx, g, COIL_R, COPPER);
    ctx.lineWidth = 1.5;
    const turns = Math.round((windingTo - windingFrom) * unit / 2.6);
    for (let i = 0; i <= turns; ++i) {
        const height = windingTo + (windingFrom - windingTo) * i / turns;
        ctx.beginPath();
        ctx.ellipse(cx, place(g, 0, 0, height).y, radius, radius * flatness(height), 0, 0, Math.PI);
        ctx.stroke();
    }
}

// Polished metal mirrors its surroundings: the glowing copper in the middle, a violet sheen to the sides of it
const RING_STOPS = [0, .07, .24, .39, .5, .6, .77, .93, 1];
const RING_NEAR = [
    '#2a2522', '#5c524d', '#a79da3', '#d2b083', '#fff3d2', '#cfa877', '#978c96', '#50463f', '#2a2522',
];
const RING_NEAR_LIGHT = [
    '#6d6260', '#b9adb0', '#efe8f4', '#ffe9c4', '#ffffff', '#ffe2b6', '#ddd3e4', '#a0938f', '#6d6260',
];
const RING_FAR = [
    '#2a2522', '#3b3431', '#4e4647', '#75593c', '#b98a55', '#6f5437', '#4a4244', '#37302d', '#2a2522',
];
const RING_FAR_LIGHT = [
    '#6d6260', '#6f6461', '#7d7377', '#a88258', '#f0c088', '#a07b52', '#746a6e', '#675c58', '#6d6260',
];

/** One side of the toroid. Through the gaps the other side and the secondary stay visible. */
function drawToroid(ctx: CanvasRenderingContext2D, g: Geometry, near: boolean) {
    for (const azimuth of HOLDER_AZIMUTHS.filter((candidate) => candidate < Math.PI === near)) {
        drawHolder(ctx, g, azimuth);
    }
    const [from, to] = near ? [0, Math.PI] : [Math.PI, TAU];
    for (const {height, radius} of RINGS) {
        const shade = (colors: string[]) => across(ctx, g, radius, colors, RING_STOPS);
        tube(
            ctx, bend(g, () => radius, height, from, to), g.unit * TOROID_TUBE,
            shade(near ? RING_NEAR : RING_FAR), shade(near ? RING_NEAR_LIGHT : RING_FAR_LIGHT),
        );
    }
}

function drawHolder(ctx: CanvasRenderingContext2D, g: Geometry, azimuth: number) {
    const near = azimuth < Math.PI;
    const inner = RINGS.map(({height}) => place(g, HOLDER_INNER_R, azimuth, height));
    const outer = RINGS.map(({height, radius}) => place(g, radius, azimuth, height));
    ctx.beginPath();
    [...inner, ...outer.reverse()].forEach(({x, y}) => ctx.lineTo(x, y));
    ctx.closePath();
    const fill = ctx.createLinearGradient(inner[0].x, 0, outer[3].x, 0);
    fill.addColorStop(0, near ? 'rgba(255, 196, 128, .34)' : 'rgba(255, 190, 120, .16)');
    fill.addColorStop(1, near ? 'rgba(190, 200, 210, .2)' : 'rgba(170, 180, 190, .1)');
    ctx.fillStyle = fill;
    ctx.fill();
    ctx.strokeStyle = near ? 'rgba(255, 232, 200, .5)' : 'rgba(255, 226, 190, .2)';
    ctx.lineWidth = Math.max(.8, g.unit * .0014);
    ctx.stroke();
}

/** Everything that does not move, from the back to the front. */
function drawCoil(ctx: CanvasRenderingContext2D, g: Geometry) {
    ctx.lineJoin = 'round';
    drawPlate(ctx, g);
    drawPrimary(ctx, g, false);
    drawToroid(ctx, g, false);
    drawSecondary(ctx, g);
    const [foot, tip] = breakout(g);
    const wire = ctx.createLinearGradient(foot.x, foot.y, tip.x, tip.y);
    wire.addColorStop(0, '#b99a78');
    wire.addColorStop(1, '#f1ecf8');
    ctx.strokeStyle = wire;
    ctx.lineCap = 'round';
    ctx.lineWidth = Math.max(1.3, g.unit * .0026);
    ctx.beginPath();
    ctx.moveTo(foot.x, foot.y);
    ctx.lineTo(tip.x, tip.y);
    ctx.stroke();
    // Over the wire, so that it comes out from inside
    drawPrimary(ctx, g, true);
    drawToroid(ctx, g, true);
}

/** The wire which all sparks start from: its foot on the secondary inside the toroid, and its tip. */
function breakout(g: Geometry): [Point, Point] {
    const foot = place(g, COIL_R, .15 * Math.PI, TOROID_HEIGHT + RING_PITCH);
    return [foot, {x: foot.x + g.unit * .265, y: foot.y - g.unit * .078}];
}

/** One arm with its twigs: crooked in detail, but always pulled back to its general direction. */
function growArm(
    start: Point, angle: number, length: number, strength: number, scale: number, pieces: SparkPiece[], depth = 0,
) {
    let from = start;
    let heading = angle;
    let general = angle;
    let untilBranch = length * (depth === 0 ? .12 : .2) * Math.random();
    for (let travelled = 0; travelled < length && pieces.length < MAX_PIECES;) {
        const step = (2.5 + Math.random() * 4.5) * scale;
        general += (Math.random() - .5) * .16;
        heading = general + (heading - general) * .45 + (Math.random() - .5) * 1.35;
        const to = {x: from.x + Math.cos(heading) * step, y: from.y + Math.sin(heading) * step};
        const left = 1 - travelled / length;
        pieces.push({from, strength: strength * (.25 + .75 * left), to});
        from = to;
        travelled += step;
        untilBranch -= step;
        if (untilBranch <= 0 && depth < 3) {
            const side = Math.random() < .5 ? -1 : 1;
            growArm(
                from, general + side * (.35 + Math.random() * .75), length * left * (.25 + Math.random() * .45),
                strength * (.3 + .45 * left), scale, pieces, depth + 1,
            );
            untilBranch = length * (.05 + Math.random() * .15) + (4 + Math.random() * 8) * scale;
        }
    }
}

/** A spark that found its way: out to the side, then down to the target, with a few twigs that did not. */
function growImpact(start: Point, target: Point, unit: number, scale: number): SparkPiece[] {
    // How far each point is beside the curve. The middle between two known ones is moved by less and less.
    const aside = new Array<number>(129).fill(0);
    let amplitude = .13 * unit;
    for (let gap = 64; gap >= 1; gap /= 2) {
        for (let i = gap; i < 128; i += 2 * gap) {
            aside[i] = (aside[i - gap] + aside[i + gap]) / 2 + (Math.random() - .5) * amplitude;
        }
        amplitude *= .6;
    }
    const corner = {
        x: start.x + (target.x - start.x) * (.9 + Math.random() * .35),
        y: start.y - unit * (.02 + Math.random() * .1),
    };
    const points = aside.map((offset, i) => {
        const t = i / 128;
        const along = (from: number, over: number, to: number) =>
            (1 - t) ** 2 * from + 2 * t * (1 - t) * over + t * t * to;
        const dx = (1 - t) * (corner.x - start.x) + t * (target.x - corner.x);
        const dy = (1 - t) * (corner.y - start.y) + t * (target.y - corner.y);
        const length = Math.hypot(dx, dy) || 1;
        return {
            x: along(start.x, corner.x, target.x) - dy / length * offset,
            y: along(start.y, corner.y, target.y) + dx / length * offset,
        };
    });
    const pieces = points.slice(1).map((to, i) => ({from: points[i], strength: .99, to}));
    for (let i = 0; i < 9; ++i) {
        const at = 6 + Math.floor(Math.random() * 105);
        const general = Math.atan2(points[at + 6].y - points[at].y, points[at + 6].x - points[at].x);
        const side = Math.random() < .5 ? -1 : 1;
        growArm(
            points[at], general + side * (.4 + Math.random() * .6), unit * (.04 + Math.random() * .14), .55, scale,
            pieces, 1,
        );
    }
    // Creeping over the ground
    for (const angle of [.1, .5, Math.PI - .4, Math.PI - .05]) {
        growArm(target, angle, unit * (.02 + Math.random() * .05), .6, scale, pieces, 2);
    }
    return pieces;
}

function paintLayers(
    pieces: SparkPiece[], layers: SparkLayer[], scale: number, wantedResolution: number, brightness: number,
    view: HTMLElement,
): SparkPicture {
    const xs = pieces.map(({to}) => to.x).concat(pieces[0].from.x);
    const ys = pieces.map(({to}) => to.y).concat(pieces[0].from.y);
    const margin = Math.max(...layers.map(({blur, width: lineWidth}) => 2.6 * blur + lineWidth)) * scale + 2;
    // What is outside of the window does not have to be painted
    const left = Math.floor(Math.max(0, Math.min(...xs)) - margin);
    const top = Math.floor(Math.max(0, Math.min(...ys)) - margin);
    const width = Math.ceil(Math.min(view.offsetWidth, Math.max(...xs)) + margin) - left;
    const height = Math.ceil(Math.min(view.offsetHeight, Math.max(...ys)) + margin) - top;
    const resolution = Math.min(wantedResolution, Math.sqrt(MAX_PICTURE_PIXELS / (width * height)));
    const canvas = document.createElement('canvas');
    canvas.width = Math.ceil(width * resolution);
    canvas.height = Math.ceil(height * resolution);
    const ctx = canvas.getContext('2d');
    ctx.scale(canvas.width / width, canvas.height / height);
    ctx.translate(-left, -top);
    ctx.globalCompositeOperation = 'lighter';
    ctx.lineCap = 'round';
    for (const {blur, color, opacity, width: lineWidth} of layers) {
        ctx.filter = `blur(${blur * scale * resolution}px)`;
        for (let level = 0; level < SPARK_LEVELS; ++level) {
            const strength = (level + .5) / SPARK_LEVELS;
            ctx.lineWidth = lineWidth * scale * (.35 + .65 * strength);
            ctx.strokeStyle = `rgba(${color}, ${Math.min(1, opacity * brightness * (.3 + .7 * strength))})`;
            ctx.beginPath();
            for (const piece of pieces) {
                if (Math.min(SPARK_LEVELS - 1, Math.floor(piece.strength * SPARK_LEVELS)) === level) {
                    ctx.moveTo(piece.from.x, piece.from.y);
                    ctx.lineTo(piece.to.x, piece.to.y);
                }
            }
            ctx.stroke();
        }
    }
    return {canvas, height, left, top, width};
}

/** A spark as on a photo: fine white threads in a violet haze, thinning out towards the tips. */
function paintStreamer(
    pieces: SparkPiece[], scale: number, brightness: number, view: HTMLElement,
): Pick<Streamer, 'haze' | 'threads'> {
    const flash = brightness > FLASH_FROM;
    // Large ones are blurred enough to get by with less
    const resolution = (window.devicePixelRatio || 1) / Math.max(1, scale * .8);
    const haze = flash ? [...HAZE_LAYERS, FLASH_HAZE] : HAZE_LAYERS;
    const threads = flash ? [...THREAD_LAYERS, FLASH_THREAD] : THREAD_LAYERS;
    return {
        haze: paintLayers(pieces, haze, scale, resolution * HAZE_RESOLUTION, brightness, view),
        threads: paintLayers(pieces, threads, scale, resolution, brightness, view),
    };
}

/** From 1 at its beginning to 0 at the end. */
function fade({born, dies, impact}: Streamer, now: number) {
    const age = (now - born) / (dies - born);
    // The current to the ground comes in several surges
    const surge = impact ? .84 + .16 * Math.cos(age * 3 * TAU) : 1;
    return Math.max(0, 1 - age * age) * surge;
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
    private nextImpact?: number;

    public componentDidMount() {
        this.observer = new ResizeObserver(() => this.resize());
        this.observer.observe(this.canvasRef.current);
        if (!this.props.music && window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
            return;
        }
        const tick = (now: number) => {
            this.frame = requestAnimationFrame(tick);
            if (now - this.lastFrame >= (this.props.music ? MUSIC_FRAME_MS : FRAME_MS) - 2 && this.geometry) {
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
        // On the connect screen the canvas is wider than the place of the coil, so that sparks can reach out of it
        this.geometry = this.props.music ?
            measureForMusic(width, height) : measure(canvas.parentElement.offsetWidth, height);
        drawCoil(this.coil.getContext('2d'), this.geometry);
        // One settled discharge to start with; with reduced motion it is also the only one
        this.streamers = [];
        if (!this.props.music) {
            this.strike(performance.now(), 900, undefined, undefined, .7);
        }
        this.draw(performance.now());
    }

    // Fine on a small picture, and not thinner than a hair on a projector
    private get lineScale() {
        return Math.max(1, this.geometry.unit / 620);
    }

    // The length is a share of the coil's size, the direction goes from 0 (right) to 1 (steeply up). No two sparks are
    // alike: most are rather short and dim, and now and then there is a long one of glaring brightness.
    private strike(
        now: number, lifeMs: number, length: number = .24, direction: number = Math.random(),
        energy: number = Math.pow(Math.random(), 1.8),
    ) {
        const {unit} = this.geometry;
        const pieces: SparkPiece[] = [];
        // Only ever from the tip of the breakout wire, which is what it is there for
        const [, tip] = breakout(this.geometry);
        // In the direction of the wire, more to the side than up
        const angle = -Math.PI * (direction * .32 - .04);
        const look = this.props.music?.look;
        const usual = this.streamers.length < CROWDED ?
            1 + Math.round(energy * 2 + Math.random() * 1.4) : 1 + Math.round(energy);
        const arms = Math.max(1, Math.round(usual * (look?.branches ?? 1)));
        for (let i = 0; i < arms; ++i) {
            const spread = ((i + Math.random()) / arms - .5) * (arms > 1 ? 1.2 : .5);
            const share = (i === 0 ? 1 : .45 + Math.random() * .5);
            // The longest ones may leave the picture
            const reach = unit * length * share * (this.props.music ? .7 + .9 * energy : .4 + 1.1 * energy) * WANDERING;
            growArm(tip, angle + spread, reach, share, this.lineScale, pieces);
        }
        // In the visualization they have to hold their own next to those that hit the ground
        const [dimmest, thickness] = this.props.music ? [.5, 1.05 + .3 * energy] : [.28, 1];
        const brightness = (dimmest + 1.3 * energy) * (.85 + Math.random() * .3) * (look?.brightness ?? 1);
        this.streamers.push({
            ...paintStreamer(pieces, this.lineScale * thickness, brightness, this.canvasRef.current),
            born: now,
            brightness,
            dies: now + lifeMs * (.75 + .7 * energy),
        });
    }

    private hitGround(now: number) {
        const {cx, unit} = this.geometry;
        const [, tip] = breakout(this.geometry);
        // Beside the coil and a little in front of it
        const target = place(this.geometry, .4 + Math.random() * .24, Math.random() * .2 * Math.PI, 0);
        target.x = Math.min(Math.max(target.x, cx + unit * .39), this.canvasRef.current.offsetWidth - 12);
        target.y = Math.min(target.y, this.canvasRef.current.offsetHeight - 22);
        const pieces = growImpact(tip, target, unit, this.lineScale);
        this.streamers.push({
            ...paintStreamer(pieces, this.lineScale * 1.3, IMPACT_BRIGHTNESS, this.canvasRef.current),
            born: now,
            brightness: IMPACT_BRIGHTNESS,
            dies: now + IMPACT_LIFE_MS,
            impact: target,
        });
    }

    private advance(now: number) {
        this.streamers = this.streamers.filter((streamer) => streamer.dies > now);
        if (this.props.music) {
            const strikes = this.props.music.getStrikes(now);
            const free = Math.max(0, Math.min(MAX_NEW_STREAMERS, ENOUGH_STREAMERS - this.streamers.length));
            const look = this.props.music.look;
            // New notes and bursts are always shown, the rest only as far as there is room
            const shown = [
                ...strikes.filter((strike) => strike.first).slice(-MAX_NEW_STREAMERS),
                ...strikes.filter((strike) => !strike.first).slice(0, free),
            ];
            for (const {lifeMs, pitch, strength} of look.length > 0 ? shown : []) {
                // Low notes make longer sparks. High ones go more to the left, so a melody can be seen moving.
                const length = (.24 + .84 * strength) * (1.1 - .35 * pitch) * look.length;
                this.strike(now, lifeMs, length, pitch * .6 + Math.random() * .4);
            }
            // Together with another spark, so it always fits the rhythm
            if (strikes.length > 0 && look.impacts >= .5) {
                const pause = 60000 / look.impacts;
                // More of them have to show at once, not only after a long pause which was planned before
                if (this.nextImpact !== undefined) {
                    this.nextImpact = Math.min(this.nextImpact, now + 1.2 * pause);
                }
                if (this.nextImpact === undefined || now >= this.nextImpact) {
                    if (this.nextImpact !== undefined) {
                        this.hitGround(now);
                    }
                    this.nextImpact = now + pause * (.8 + Math.random() * .4);
                }
            }
            this.streamers = this.streamers.slice(-MAX_STREAMERS);
        } else if (now >= this.nextStrike) {
            // Bursts with pauses in between, as if playing a slow rhythm
            this.strike(now, 90 + Math.random() * 130);
            const pause = this.props.excited ? .02 : .06;
            this.nextStrike = now + (Math.random() < pause ? 500 + Math.random() * 700 : 40 + Math.random() * 90);
        }
    }

    /** The light on the ground, which is not visible otherwise. */
    private drawImpactLight(ctx: CanvasRenderingContext2D, streamer: Streamer, now: number) {
        if (!streamer.impact) {
            return;
        }
        const radius = this.geometry.unit * .34;
        const light = ctx.createRadialGradient(0, 0, 0, 0, 0, radius);
        light.addColorStop(0, 'rgba(232, 242, 255, .95)');
        light.addColorStop(.07, 'rgba(150, 180, 255, .7)');
        light.addColorStop(.3, 'rgba(80, 100, 250, .45)');
        light.addColorStop(1, 'rgba(70, 90, 240, 0)');
        ctx.save();
        ctx.globalAlpha = fade(streamer, now);
        ctx.translate(streamer.impact.x, streamer.impact.y);
        ctx.scale(1, flatness(0));
        ctx.fillStyle = light;
        ctx.fillRect(-radius, -radius, 2 * radius, 2 * radius);
        ctx.restore();
    }

    private draw(now: number) {
        const canvas = this.canvasRef.current;
        const ctx = canvas.getContext('2d');
        const {unit} = this.geometry;
        const [, tip] = breakout(this.geometry);
        const width = canvas.offsetWidth;
        const height = canvas.offsetHeight;
        ctx.globalCompositeOperation = 'source-over';
        ctx.clearRect(0, 0, width, height);
        // The brightest spark lights up the surroundings
        const light = Math.max(0, ...this.streamers.map((streamer) => streamer.brightness * fade(streamer, now)));
        if (light > 0) {
            const glow = ctx.createRadialGradient(tip.x, tip.y, 0, tip.x, tip.y, unit * .5);
            glow.addColorStop(0, `rgba(80, 100, 245, ${Math.min(.5, .24 * light)})`);
            glow.addColorStop(1, 'rgba(80, 100, 245, 0)');
            ctx.fillStyle = glow;
            ctx.fillRect(0, 0, width, height);
        }
        this.streamers.forEach((streamer) => this.drawImpactLight(ctx, streamer, now));
        ctx.drawImage(this.coil, 0, 0, width, height);
        ctx.globalCompositeOperation = 'lighter';
        if (light > 0) {
            // Its reflection on the metal
            const shine = ctx.createRadialGradient(tip.x, tip.y, 0, tip.x, tip.y, unit * .42);
            shine.addColorStop(0, `rgba(125, 150, 255, ${Math.min(.42, .2 * light)})`);
            shine.addColorStop(1, 'rgba(125, 150, 255, 0)');
            ctx.fillStyle = shine;
            ctx.globalCompositeOperation = 'source-atop';
            ctx.fillRect(0, 0, width, height);
            ctx.globalCompositeOperation = 'lighter';
        }
        for (const streamer of this.streamers) {
            const visible = fade(streamer, now);
            for (const [{canvas: picture, height: h, left, top, width: w}, alpha] of [
                [streamer.haze, visible], [streamer.threads, visible ** (streamer.impact ? 1.6 : 3)],
            ] as Array<[SparkPicture, number]>) {
                ctx.globalAlpha = alpha;
                ctx.drawImage(picture, left, top, w, h);
            }
        }
        ctx.globalAlpha = 1;
    }
}
