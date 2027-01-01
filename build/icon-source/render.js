// Writes all icon files of the app. Run from the repository root: npx electron build/icon-source/render.js
const {app, BrowserWindow} = require('electron');
const fs = require('fs');
const path = require('path');
const {SIZES, drawIcon} = require('./draw.js');

const ROOT = path.join(__dirname, '../..');

// An ICO is a directory of images; Windows accepts PNG data for every one of them
function makeIco(images) {
    const head = Buffer.alloc(6 + 16 * images.length);
    head.writeUInt16LE(1, 2);
    head.writeUInt16LE(images.length, 4);
    let offset = head.length;
    images.forEach(({size, png}, i) => {
        const at = 6 + 16 * i;
        head.writeUInt8(size % 256, at);
        head.writeUInt8(size % 256, at + 1);
        head.writeUInt16LE(1, at + 4);
        head.writeUInt16LE(32, at + 6);
        head.writeUInt32LE(png.length, at + 8);
        head.writeUInt32LE(offset, at + 12);
        offset += png.length;
    });
    return Buffer.concat([head, ...images.map(({png}) => png)]);
}

app.disableHardwareAcceleration();
app.whenReady().then(async () => {
    const window = new BrowserWindow({show: false});
    await window.loadURL('about:blank');
    const images = [];
    for (const size of SIZES) {
        const source = 'data:image/svg+xml;base64,' + Buffer.from(drawIcon(size)).toString('base64');
        const url = await window.webContents.executeJavaScript(`(async () => {
            const image = new Image();
            image.src = '${source}';
            await image.decode();
            const canvas = document.createElement('canvas');
            canvas.width = canvas.height = ${size};
            canvas.getContext('2d').drawImage(image, 0, 0);
            return canvas.toDataURL('image/png');
        })()`);
        images.push({size, png: Buffer.from(url.split(',')[1], 'base64')});
    }
    const pngOf = (size) => images.find((image) => image.size === size).png;
    fs.writeFileSync(path.join(ROOT, 'build/icon.ico'), makeIco(images));
    // The build folder is not part of the packaged app, so the window needs its own copy
    fs.writeFileSync(path.join(ROOT, 'app-icon.ico'), makeIco(images));
    fs.writeFileSync(path.join(ROOT, 'build/icon.png'), pngOf(256));
    fs.writeFileSync(path.join(ROOT, 'app-icon.png'), pngOf(256));
    fs.writeFileSync(path.join(ROOT, '128x128.png'), pngOf(128));
    fs.writeFileSync(path.join(ROOT, '16x16.png'), pngOf(16));
    app.exit(0);
}).catch((error) => {
    console.error(error);
    app.exit(1);
});
