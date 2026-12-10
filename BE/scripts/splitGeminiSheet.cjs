'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const sharp = require('sharp');
const sources = require('./variantCatalogSources.json');

async function main() {
  const [family, ...colours] = process.argv.slice(2);
  const source = sources.find(item => item.file === `${family}.jpg`);
  assert.ok(source && /^\d{5}_00$/.test(family), 'Unknown catalog family');
  assert.ok(colours.length === 5 && new Set(colours).size === 5, 'Pass five distinct colours in reading order');
  const existingColours = source.colors ?? ['red', 'blue', 'black', 'pink', 'white'];
  assert.ok(colours.every(colour => existingColours.includes(colour)), 'Colours must correspond to existing SKUs');

  const folder = path.resolve(__dirname, '../../clothes_upt');
  const sheet = path.join(folder, `${family}_gemini-sheet.jpg`);
  const { width, height } = await sharp(sheet).metadata();
  assert.ok(width >= 900 && height >= 600 && width % 3 === 0 && height % 2 === 0,
    'Expected a visually verified 3-by-2 grid with equal cells');
  const cellWidth = width / 3;
  const cellHeight = height / 2;
  const outputs = await Promise.all(colours.map((colour, index) => sharp(sheet).extract({
    left: index % 3 * cellWidth,
    top: Math.floor(index / 3) * cellHeight,
    width: cellWidth,
    height: cellHeight,
  }).jpeg({ quality: 94 }).toBuffer()));

  for (const [index, colour] of colours.entries()) {
    const file = path.join(folder, `${family}_${colour}.jpg`);
    await fs.writeFile(file, outputs[index], { flag: 'wx' });
  }
  console.log(`Saved five ${cellWidth} × ${cellHeight} images for ${family}.`);
}

main().catch(error => {
  console.error(error.message);
  process.exitCode = 1;
});
