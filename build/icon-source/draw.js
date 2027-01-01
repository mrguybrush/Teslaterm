// The Flux icon: a phi, the symbol for magnetic flux, whose stem is a copper winding.
// Small sizes are drawn on their own pixel grid, as a scaled-down large one would blur.
//            stem: width, turn, gap, turns; ring: rx, ry, stroke; space between the two (all in pixels)
const GRID = {
    16: {stem: [4, 2, 1, 5], ring: [6, 4.2, 2], space: 1},
    20: {stem: [4, 2, 1, 6], ring: [7.4, 5.2, 2.2], space: 1},
    24: {stem: [6, 2, 1, 7], ring: [9, 6.4, 2.4], space: 1},
    32: {stem: [8, 3, 2, 6], ring: [11.6, 8.4, 3], space: 1},
    40: {stem: [10, 4, 2, 6], ring: [14.4, 10.4, 3.8], space: 1.4},
    48: {stem: [12, 4, 2, 7], ring: [17, 12.4, 4.4], space: 1.6},
    64: {stem: [14, 4, 2, 9], ring: [22, 16, 5.6], space: 2},
    128: {stem: [28, 7, 3, 11], ring: [43.5, 32, 11], space: 3.5},
    256: {stem: [56, 14, 5, 11], ring: [87, 64, 22], space: 7},
};

function drawIcon(size) {
    const {stem: [w, turn, gap, turns], ring: [rx, ry, stroke], space} = GRID[size];
    const c = size / 2;
    const top = Math.floor((size - turns * turn - (turns - 1) * gap) / 2);
    const corner = size * .225;
    const bars = Array.from({length: turns}, (_, i) =>
        `<rect x="${c - w / 2}" y="${top + i * (turn + gap)}" width="${w}" height="${turn}"`
        + ` rx="${size < 40 ? 0 : turn / 2}" fill="url(#copper)"/>`);
    const edge = size < 48 ? '' : `<rect x="${size / 170}" y="${size / 170}" width="${size - size / 85}"`
        + ` height="${size - size / 85}" rx="${corner - size / 170}" fill="none" stroke="url(#edge)" stroke-width="${size / 85}"/>`;
    return `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 ${size} ${size}"><defs>
<linearGradient id="bg" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#2c403a"/><stop offset="1" stop-color="#0d1312"/></linearGradient>
<linearGradient id="edge" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#8fb5a8" stop-opacity=".55"/><stop offset="1" stop-color="#8fb5a8" stop-opacity=".12"/></linearGradient>
<linearGradient id="patina" gradientUnits="userSpaceOnUse" x1="0" y1="${c - ry}" x2="0" y2="${c + ry}"><stop offset="0" stop-color="#c2f7e6"/><stop offset=".55" stop-color="#7cd0b6"/><stop offset="1" stop-color="#4fa58c"/></linearGradient>
<linearGradient id="copper" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="#b8642f"/><stop offset=".34" stop-color="#ffd6b2"/><stop offset=".62" stop-color="#ec9a5f"/><stop offset="1" stop-color="#9c5222"/></linearGradient>
<mask id="cut"><rect width="${size}" height="${size}" fill="#fff"/><rect x="${c - w / 2 - space}" width="${w + 2 * space}" height="${size}" fill="#000"/></mask></defs>
<rect width="${size}" height="${size}" rx="${corner}" fill="url(#bg)"/>${edge}
<ellipse cx="${c}" cy="${c}" rx="${rx}" ry="${ry}" fill="none" stroke="url(#patina)" stroke-width="${stroke}" mask="url(#cut)"/>
${bars.join('')}</svg>`;
}

module.exports = {SIZES: Object.keys(GRID).map(Number), drawIcon};
