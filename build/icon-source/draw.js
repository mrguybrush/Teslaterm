// The Flux icon: a coil with its toroid of stacked tubes and one streamer striking from the breakout wire.
// Everything is laid out on 256 units. The small sizes are drawn separately on their own pixel grid, as a
// scaled-down large one would blur.
const SIZES = [16, 20, 24, 32, 40, 48, 64, 128, 256];

const DEFS = `<defs>
<linearGradient id="bg" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#2b235c"/><stop offset=".6" stop-color="#141129"/><stop offset="1" stop-color="#090a12"/></linearGradient>
<radialGradient id="glow" gradientUnits="userSpaceOnUse" cx="186" cy="62" r="130"><stop offset="0" stop-color="#8f7bff" stop-opacity=".6"/><stop offset="1" stop-color="#8f7bff" stop-opacity="0"/></radialGradient>
<linearGradient id="edge" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#b7a8ff" stop-opacity=".55"/><stop offset="1" stop-color="#b7a8ff" stop-opacity=".08"/></linearGradient>
<linearGradient id="copper" gradientUnits="userSpaceOnUse" x1="76" y1="0" x2="140" y2="0"><stop offset="0" stop-color="#8f4519"/><stop offset=".36" stop-color="#ffd0a6"/><stop offset=".62" stop-color="#ee9250"/><stop offset="1" stop-color="#7d3a14"/></linearGradient>
<linearGradient id="near" gradientUnits="userSpaceOnUse" x1="14" y1="0" x2="202" y2="0"><stop offset="0" stop-color="#9c8ca2"/><stop offset=".24" stop-color="#e6d9ef"/><stop offset=".5" stop-color="#fff2d2"/><stop offset=".76" stop-color="#e0c8b4"/><stop offset="1" stop-color="#948399"/></linearGradient>
<linearGradient id="far" gradientUnits="userSpaceOnUse" x1="14" y1="0" x2="202" y2="0"><stop offset="0" stop-color="#6d6072"/><stop offset=".5" stop-color="#b9854c"/><stop offset="1" stop-color="#66596c"/></linearGradient>
<filter id="blur" x="-60%" y="-60%" width="220%" height="220%"><feGaussianBlur stdDeviation="8"/></filter>
<clipPath id="tile"><rect width="256" height="256" rx="58"/></clipPath></defs>`;

// Each branch: its points, and its width at the start and at the end
const STREAMER = [
    [[[166, 104], [180, 92], [178, 78], [196, 66], [194, 50], [214, 36], [216, 18], [236, 2]], 9, 4],
    [[[196, 66], [214, 68], [224, 58], [244, 60], [262, 50]], 6, 3],
    [[[178, 78], [166, 64], [168, 48], [154, 34], [156, 18]], 6, 3],
];

/** Outline of a line which gets thinner from one end to the other */
function taper(points, from, to) {
    const left = [];
    const right = [];
    points.forEach(([x, y], i) => {
        const [x0, y0] = points[Math.max(0, i - 1)];
        const [x1, y1] = points[Math.min(points.length - 1, i + 1)];
        const length = Math.hypot(x1 - x0, y1 - y0);
        const half = (from + (to - from) * i / (points.length - 1)) / 2 / length;
        left.push([x - (y1 - y0) * half, y + (x1 - x0) * half]);
        right.unshift([x + (y1 - y0) * half, y - (x1 - x0) * half]);
    });
    return [...left, ...right].map((point) => point.map((v) => v.toFixed(1)).join()).join(' ');
}

function streamer(branches, widen) {
    const shapes = (factor) => branches
        .map(([points, from, to]) => `<polygon points="${taper(points, from * factor, to * factor)}"/>`).join('');
    return `<g fill="#8f78ff" filter="url(#blur)">${shapes(2.6 * widen)}</g><g fill="#f8f5ff">${shapes(widen)}</g>`;
}

function drawLarge(size) {
    const detailed = size >= 64;
    const radii = detailed ? [64, 84, 94, 84, 64] : [68, 94, 94, 68];
    const pitch = detailed ? 18 : 24;
    const widen = detailed ? 1 : 1.55;
    const turn = detailed ? 12.5 : 18;
    const ring = (radius, i, side) => {
        const y = 194 - i * pitch;
        return `<path d="M${108 - radius} ${y} A${radius} ${radius * .13} 0 0 ${side} ${108 + radius} ${y}"/>`;
    };
    const winding = Array.from({length: 9}, (_, i) =>
        `<rect x="76" y="${150 + i * turn}" width="64" height="${turn * .72}" rx="${turn * .36}"/>`).join('');
    return (detailed ? `<g fill="none" stroke="url(#far)" stroke-width="6">${radii.map((r, i) => ring(r, i, 1)).join('')}</g>` : '')
        + `<g fill="url(#copper)">${winding}</g>`
        + `<g fill="none" stroke="url(#near)" stroke-width="${detailed ? 8.5 : 12}" stroke-linecap="round">`
        + radii.map((r, i) => ring(r, i, 0)).join('') + '</g>'
        + `<path d="M138 ${detailed ? 129 : 128} L166 104" stroke="#efe6f6" stroke-width="${6 * widen}" stroke-linecap="round"/>`
        + streamer(detailed ? STREAMER : STREAMER.slice(0, 2), widen);
}

// In pixels: tubes as [left, top, width], their height, the winding as [left, top, width, turns, turn, gap]
// and the streamer with its width
const PIXELS = {
    16: {bolt: [[9, 7], [11.5, 5], [10.5, 3.5], [14.5, .5]], boltWidth: 1.7, height: 1, tubes: [[3, 7, 7], [2, 9, 9], [3, 11, 7]], winding: [5, 13, 3, 2, 1, 1]},
    20: {bolt: [[11, 9], [14.3, 6.3], [13, 4.6], [18, 1]], boltWidth: 1.9, height: 1, tubes: [[4, 9, 9], [2, 11, 13], [2, 13, 13], [4, 15, 9]], winding: [6, 17, 5, 2, 1, 1]},
    24: {bolt: [[13, 10], [17, 7], [15.6, 5.2], [21.5, 1]], boltWidth: 2.2, height: 1, tubes: [[5, 10, 10], [3, 12, 14], [2, 14, 16], [3, 16, 14], [5, 18, 10]], winding: [7, 20, 6, 2, 1, 1]},
    32: {bolt: [[17, 13], [22.5, 9], [20.8, 6.6], [29, 1]], boltWidth: 2.8, height: 2, tubes: [[6, 13, 14], [3, 16, 20], [3, 19, 20], [6, 22, 14]], winding: [9, 25, 8, 3, 2, 1]},
};

function drawSmall(size) {
    const unit = 256 / size;
    const {bolt, boltWidth, height, tubes, winding: [left, top, width, turns, turn, gap]} = PIXELS[size];
    const rect = (x, y, w, h) =>
        `<rect x="${x * unit}" y="${y * unit}" width="${w * unit}" height="${h * unit}" rx="${h > 1 ? unit / 2 : 0}"/>`;
    return `<g fill="url(#copper)">${Array.from({length: turns}, (_, i) => rect(left, top + i * (turn + gap), width, turn)).join('')}</g>`
        + `<g fill="url(#near)">${tubes.map(([x, y, w]) => rect(x, y, w, height)).join('')}</g>`
        + streamer([[bolt.map((point) => point.map((v) => v * unit)), boltWidth * unit, boltWidth * unit * .7]], 1);
}

function drawIcon(size) {
    return `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 256 256">${DEFS}
<g clip-path="url(#tile)"><rect width="256" height="256" fill="url(#bg)"/><rect width="256" height="256" fill="url(#glow)"/>
${PIXELS[size] ? drawSmall(size) : drawLarge(size)}</g>
${size < 48 ? '' : '<rect x="1.5" y="1.5" width="253" height="253" rx="56.5" fill="none" stroke="url(#edge)" stroke-width="3"/>'}</svg>`;
}

module.exports = {SIZES, drawIcon};
