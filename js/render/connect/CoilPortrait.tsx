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

interface Streamer {
    // Drawn only once, blurring it again for every frame would take too long
    picture: HTMLCanvasElement;
    // Of the picture per pixel of the page
    resolution: number;
    left: number;
    top: number;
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
const MAX_PIECES = 1200;
// Being crooked, an arm reaches less far than it is long
const WANDERING = 1.15;
// From this many sparks at the same time each gets fewer arms, they would only merge into a white spot
const CROWDED = 6;
// From the haze to the thread in its middle, sizes in pixels
const SPARK_LAYERS = [
    {blur: 7, color: '150, 50, 255', opacity: .5, width: 6},
    {blur: 1.8, color: '190, 80, 255', opacity: .75, width: 2.2},
    {blur: .45, color: '250, 225, 255', opacity: .95, width: .9},
];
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
const TOROID_R = .19;
const TOROID_HEIGHT = .466;
const TOROID_TUBE = .0092;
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
    const shift = Math.max(0, Math.min(unit * .17, width / 2 - unit * (PLATE_R + .02)));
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
    drawPrimary(ctx, g, true);
    drawToroid(ctx, g, true);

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
}

/** The wire on the topmost tube which all sparks start from: its foot and its tip. */
function breakout(g: Geometry): [Point, Point] {
    const {height, radius} = RINGS[RINGS.length - 1];
    const foot = place(g, radius, .28 * Math.PI, height);
    return [foot, {x: foot.x + g.unit * .074, y: foot.y - g.unit * .05}];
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
        const step = (2 + Math.random() * 4) * scale;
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

/** A spark as on a photo: fine white threads in a violet haze, thinning out towards the tips. */
function paintStreamer(pieces: SparkPiece[], scale: number): Pick<Streamer, 'picture' | 'resolution' | 'left' | 'top'> {
    const xs = pieces.map(({to}) => to.x).concat(pieces[0].from.x);
    const ys = pieces.map(({to}) => to.y).concat(pieces[0].from.y);
    const margin = 26 * scale;
    const left = Math.floor(Math.min(...xs) - margin);
    const top = Math.floor(Math.min(...ys) - margin);
    // Large ones are blurred enough to get by with less
    const pixels = (window.devicePixelRatio || 1) / Math.max(1, scale * .8);
    const picture = document.createElement('canvas');
    picture.width = Math.ceil((Math.max(...xs) + margin - left) * pixels);
    picture.height = Math.ceil((Math.max(...ys) + margin - top) * pixels);
    const ctx = picture.getContext('2d');
    ctx.scale(pixels, pixels);
    ctx.translate(-left, -top);
    ctx.globalCompositeOperation = 'lighter';
    ctx.lineCap = 'round';
    for (const {blur, color, opacity, width} of SPARK_LAYERS) {
        ctx.filter = `blur(${blur * scale * pixels}px)`;
        for (let level = 0; level < SPARK_LEVELS; ++level) {
            const strength = (level + .5) / SPARK_LEVELS;
            ctx.lineWidth = width * scale * (.35 + .65 * strength);
            ctx.strokeStyle = `rgba(${color}, ${opacity * (.3 + .7 * strength)})`;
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
    return {left, picture, resolution: pixels, top};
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
        this.geometry = this.props.music ? measureForMusic(width, height) : measure(width, height);
        drawCoil(this.coil.getContext('2d'), this.geometry);
        // One settled discharge to start with; with reduced motion it is also the only one
        this.streamers = [];
        if (!this.props.music) {
            this.strike(performance.now(), 900);
            this.strike(performance.now(), 900);
        }
        this.draw(performance.now());
    }

    // Fine on a small picture, and not thinner than a hair on a projector
    private get lineScale() {
        return Math.max(1, this.geometry.unit / 620);
    }

    // The length is a share of the coil's size, the direction goes from 0 (right) to 1 (upper left)
    private strike(
        now: number, lifeMs: number, length: number = .1 + Math.random() * .16, direction: number = Math.random(),
    ) {
        const pieces: SparkPiece[] = [];
        // Only ever from the tip of the breakout wire, which is what it is there for
        const [, tip] = breakout(this.geometry);
        const angle = -Math.PI * (.05 + direction * .6);
        const arms = this.streamers.length < CROWDED ? 2 + Math.floor(Math.random() * 3) : 1;
        for (let i = 0; i < arms; ++i) {
            const spread = ((i + Math.random()) / arms - .5) * 1.5;
            const share = (i === 0 ? 1 : .45 + Math.random() * .5);
            // There is less room above the coil than beside it
            const room = 1 - .28 * Math.max(0, -Math.sin(angle + spread));
            const reach = this.geometry.unit * length * share * WANDERING * room;
            growArm(tip, angle + spread, reach, share, this.lineScale, pieces);
        }
        this.streamers.push({...paintStreamer(pieces, this.lineScale), born: now, dies: now + lifeMs});
    }

    private advance(now: number) {
        this.streamers = this.streamers.filter((streamer) => streamer.dies > now);
        if (this.props.music) {
            for (const {lifeMs, pitch, strength} of this.props.music.getStrikes(now)) {
                // Low notes make longer sparks. High ones go more to the left, so a melody can be seen moving.
                const length = (.07 + .29 * strength) * (1.1 - .35 * pitch) * (.85 + Math.random() * .3);
                this.strike(now, lifeMs, length, pitch * .6 + Math.random() * .4);
            }
            this.streamers = this.streamers.slice(-MAX_STREAMERS);
        } else if (now >= this.nextStrike) {
            // Bursts with pauses in between, as if playing a slow rhythm
            this.strike(now, 90 + Math.random() * 130);
            const pause = this.props.excited ? .02 : .06;
            this.nextStrike = now + (Math.random() < pause ? 500 + Math.random() * 700 : 40 + Math.random() * 90);
        }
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
        if (this.streamers.length > 0) {
            const glow = ctx.createRadialGradient(tip.x, tip.y, 0, tip.x, tip.y, unit * .5);
            glow.addColorStop(0, 'rgba(150, 70, 240, .22)');
            glow.addColorStop(1, 'rgba(150, 70, 240, 0)');
            ctx.fillStyle = glow;
            ctx.fillRect(0, 0, width, height);
        }
        ctx.drawImage(this.coil, 0, 0, width, height);
        ctx.globalCompositeOperation = 'lighter';
        for (const {born, dies, left, picture, resolution, top} of this.streamers) {
            const age = (now - born) / (dies - born);
            ctx.globalAlpha = Math.max(0, 1 - age * age);
            ctx.drawImage(picture, left, top, picture.width / resolution, picture.height / resolution);
        }
        ctx.globalAlpha = 1;
    }
}
