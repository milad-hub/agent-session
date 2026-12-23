const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');

const root = path.join(__dirname, '..');
const deps = path.join(__dirname, '.deps');
if (!fs.existsSync(path.join(deps, 'node_modules', 'ttf2woff'))) {
  if (!process.env.npm_execpath) throw new Error('Run this through npm run font.');
  execFileSync(process.execPath, [process.env.npm_execpath, 'install', '--prefix', deps, '--no-save', 'svg2ttf@6.1.0', 'ttf2woff@3.0.0'], { stdio: 'inherit' });
}
const svg2ttf = require(path.join(deps, 'node_modules', 'svg2ttf'));
const ttf2woff = require(path.join(deps, 'node_modules', 'ttf2woff'));

const steps = 50;
const H = 1000;
const W = 5000;

function pill(x, y, w, h, clockwise) {
  const r = h / 2;
  const s = clockwise ? 1 : 0;
  if (w <= h) {
    return `M${x + r} ${y} A${r} ${r} 0 1 ${s} ${x + r} ${y + h} A${r} ${r} 0 1 ${s} ${x + r} ${y} Z`;
  }
  return clockwise
    ? `M${x + r} ${y} H${x + w - r} A${r} ${r} 0 0 1 ${x + w - r} ${y + h} H${x + r} A${r} ${r} 0 0 1 ${x + r} ${y} Z`
    : `M${x + r} ${y} A${r} ${r} 0 0 0 ${x + r} ${y + h} H${x + w - r} A${r} ${r} 0 0 0 ${x + w - r} ${y} H${x + r} Z`;
}

const BAR = 340;
const Y = (H - BAR) / 2;

function fillWidth(i) {
  return i === 0 ? 0 : Math.max(BAR, Math.round((W * i) / steps));
}

const glyphs = [];
const icons = {};
function add(name, cp, width, d, description) {
  glyphs.push(`<glyph glyph-name="${name}" unicode="&#x${cp.toString(16)};" horiz-adv-x="${width}" d="${d}"/>`);
  icons[name] = { description, default: { fontPath: 'media/bar.woff', fontCharacter: `\\${cp.toString(16).toUpperCase()}` } };
}
const LINE = 55;
const SPACE = 300;
for (let i = 0; i <= steps; i++) {
  const fw = fillWidth(i);
  const outline = pill(0, Y, W, BAR, false) + ' ' + pill(LINE, Y + LINE, W - 2 * LINE, BAR - 2 * LINE, true);
  const d = outline + (fw ? ' ' + pill(0, Y, fw, BAR, false) : '');
  add(`agent-bar-${i}`, 0xe000 + i, W + SPACE, d, `Usage bar ${i * (100 / steps)}%`);
}

const svgFont = `<?xml version="1.0" standalone="no"?>
<svg xmlns="http://www.w3.org/2000/svg"><defs><font id="agent-bar" horiz-adv-x="${W}">
<font-face font-family="agent-bar" units-per-em="${H}" ascent="${H}" descent="0"/>
<missing-glyph horiz-adv-x="0"/>
${glyphs.join('\n')}
</font></defs></svg>`;

const ttf = svg2ttf(svgFont, {});
const woff = ttf2woff(new Uint8Array(ttf.buffer));
fs.mkdirSync(path.join(root, 'media'), { recursive: true });
fs.writeFileSync(path.join(root, 'media', 'bar.woff'), Buffer.from(woff.buffer || woff));

const pkgPath = path.join(root, 'package.json');
const pkg = JSON.parse(fs.readFileSync(pkgPath, 'utf8'));
pkg.contributes.icons = icons;
fs.writeFileSync(pkgPath, JSON.stringify(pkg, null, 2) + '\n');
console.log(`bar font with ${glyphs.length} glyphs written`);
