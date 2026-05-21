const fs = require('fs');
const path = require('path');

const dir = path.join(__dirname, 'icons');
if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir);
}

// 1x1 transparent png
const pixel = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAACklEQVR4nGMAAQAABQABDQottAAAAABJRU5ErkJggg==', 'base64');

fs.writeFileSync(path.join(dir, 'icon16.png'), pixel);
fs.writeFileSync(path.join(dir, 'icon48.png'), pixel);
fs.writeFileSync(path.join(dir, 'icon128.png'), pixel);
console.log('Icons generated.');
