import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import { Resvg } from '@resvg/resvg-js';

const source = new URL('../src/assets/brand/dayenglish-mark.svg', import.meta.url);
const output = new URL('../', import.meta.url);
const svg = readFileSync(source, 'utf8').trim();
const mark = svg.match(/^<svg\b[^>]*\bviewBox="0 0 (\d+) \1"[^>]*>\s*<rect\b([^>]*)\/>\s*([\s\S]+)<\/svg>$/);
assert.ok(mark, 'Expected a square brand mark with a background rectangle first');
const [, size, plate, foreground] = mark;
const color = plate.match(/\bfill="(#[\da-f]{6})"/i)?.[1];
assert.ok(color, 'Expected a solid brand background');
const extent = Number(size);
const center = extent / 2;

function renderIcon(pixels, shape, scale = 1) {
  const inset = center * (1 - scale);
  const background = {
    square: `<rect width="${extent}" height="${extent}" fill="${color}"/>`,
    round: `<circle cx="${center}" cy="${center}" r="${center}" fill="${color}"/>`,
    transparent: '',
  }[shape];
  const image = `<svg xmlns="http://www.w3.org/2000/svg" width="${pixels}" height="${pixels}" viewBox="0 0 ${extent} ${extent}" fill="none">${background}<g transform="translate(${inset} ${inset}) scale(${scale})">${foreground}</g></svg>`;
  return new Resvg(image, { font: { loadSystemFonts: false } }).render().asPng();
}

for (const pixels of [192, 512]) {
  writeFileSync(new URL(`public/icons/dayenglish-${pixels}.png`, output), renderIcon(pixels, 'square'));
}

// Keep the mark within the central circle of radius 40% for PWA masks.
writeFileSync(new URL('public/icons/dayenglish-512-maskable.png', output), renderIcon(512, 'square', 0.94));

const resources = new URL('android/app/src/main/res/', output);
const densities = { mdpi: 1, hdpi: 1.5, xhdpi: 2, xxhdpi: 3, xxxhdpi: 4 };
for (const [density, factor] of Object.entries(densities)) {
  const directory = new URL(`mipmap-${density}/`, resources);
  writeFileSync(new URL('ic_launcher.png', directory), renderIcon(48 * factor, 'square'));
  writeFileSync(new URL('ic_launcher_round.png', directory), renderIcon(48 * factor, 'round'));
  // Android's adaptive icon keeps the center 66 dp of the 108 dp layer visible.
  writeFileSync(new URL('ic_launcher_foreground.png', directory), renderIcon(108 * factor, 'transparent', 0.7));
}

writeFileSync(new URL('values/ic_launcher_background.xml', resources),
  `<?xml version="1.0" encoding="utf-8"?>\n<resources>\n    <color name="ic_launcher_background">${color}</color>\n</resources>\n`);

console.log('Generated the DayEnglish PWA and Android launcher icons.');
