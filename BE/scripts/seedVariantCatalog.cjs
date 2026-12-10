#!/usr/bin/env node
'use strict';

const assert = require('node:assert/strict');
const { createHash } = require('node:crypto');
const fs = require('node:fs/promises');
const path = require('node:path');
const sources = require('./variantCatalogSources.json');
const sourceImages = require('./variantCatalogImages.json');

const root = path.resolve(__dirname, '../..');
const assetFolder = 'demo-catalog-v2/variants';
const defaultColors = ['red', 'blue', 'black', 'pink', 'white'];
const sizes = ['S', 'M', 'L', 'XL', '2XL'];
const priceFloor = { Dresses: 300000, Jackets: 280000, 'Long sleeves': 200000,
  'Sleeveless tops': 150000, 'T-shirts': 160000, Blouses: 190000,
  Bodysuits: 180000, Knitwear: 230000, 'Mock-neck tops': 170000, Pants: 270000, Shorts: 180000 };

function pick(key, options) {
  const hash = createHash('sha256').update(key).digest();
  return hash.readUInt32BE() % options;
}

function makePlan() {
  assert.equal(new Set(sources.map(source => source.file)).size, sources.length);
  return sources.flatMap(({ file, name, category, colors = defaultColors }) => {
    assert.match(file, /^\d{5}_00\.jpg$/);
    assert.ok(priceFloor[category]);
    const code = path.basename(file, '.jpg');
    const price = priceFloor[category] + 10000 * pick(code, 13);

    assert.ok(colors.length > 0 && new Set(colors).size === colors.length);
    return colors.map(color => {
      assert.match(color, /^[a-z]+$/);
      const sku = `${code}_${color}`;
      const label = color[0].toUpperCase() + color.slice(1);
      const aiImage = sourceImages.ai[sku];
      const isOriginal = sourceImages.original[code] === color;
      return {
        file, sku, code, aiImage, name: `${label} ${name}`, category, price,
        url: aiImage ? `/${assetFolder}/${aiImage}` : `/${assetFolder}/${file}#${sku}`,
        sizes: sizes.filter((_, index) => index < 3 + pick(sku, 3)),
        description: aiImage
          ? `Demo ${color} variant. AI-generated color preview, not a photograph of an actual ${color} item.`
          : isOriginal
            ? `Demo ${color} variant shown in its reference photo.`
            : `Demo ${color} variant. Reference photo shows the style, not the selected color.`,
      };
    });
  });
}

const referencePath = ({ file, geminiSource }) => path.join(root, geminiSource ? "clothes_upt" : "clothes", file);

async function main() {
  const plan = makePlan();
  await Promise.all(sources.map(source => fs.access(referencePath(source))));
  assert.equal(new Set(plan.map(item => item.name.toLowerCase())).size, plan.length);
  if (process.argv.includes('--image-coverage')) {
    const coverage = {};
    for (const item of plan) {
      const category = coverage[item.category] ??= { ai: 0, original: 0, missing: [] };
      if (item.aiImage) {
        await fs.access(path.join(root, 'clothes_upt', item.aiImage));
        category.ai++;
      } else if (sourceImages.original[item.code] === item.sku.slice(item.sku.lastIndexOf('_') + 1)) {
        category.original++;
      } else {
        category.missing.push({ sku: item.sku, reference: item.file });
      }
    }
    console.log(JSON.stringify(coverage, null, 2));
    return;
  }
  if (!process.argv.includes('--apply')) {
    console.log(JSON.stringify({ products: plan.length, categories: Object.fromEntries(
      Object.keys(priceFloor).map(category => [category, plan.filter(item => item.category === category).length])
    ) }));
    return;
  }

  require('dotenv').config({ path: path.join(root, 'BE/.env'), quiet: true });
  const url = new URL(process.env.DATABASE_URL);
  assert.ok(url.protocol === 'mysql:' && ['localhost', '127.0.0.1'].includes(url.hostname)
    && /^\/(moda_dev|moda_demo_test_[a-z0-9_]+)$/.test(url.pathname), 'Local demo database required');

  const aiAssets = plan.filter(item => item.aiImage);
  await Promise.all(aiAssets.map(({ aiImage }) =>
    fs.access(path.join(root, 'clothes_upt', aiImage))
  ));
  const target = path.join(root, 'FE/public', assetFolder);
  await fs.mkdir(target, { recursive: true });
  await Promise.all(sources.map(source => fs.copyFile(
    referencePath(source), path.join(target, source.file)
  )));

  await Promise.all(aiAssets.map(({ aiImage }) => fs.copyFile(
    path.join(root, 'clothes_upt', aiImage), path.join(target, aiImage)
  )));

  const { PrismaClient } = require('@prisma/client');
  const db = new PrismaClient();
  try {
    const result = await db.$transaction(async tx => {
      const existing = await tx.clothes.findMany({
        where: { sku: { in: plan.map(item => item.sku) } },
        select: { sku: true, price: true, mainImgId: true, mainImg: { select: { url: true } } },
      });
      const existingBySku = new Map(existing.map(item => [item.sku, item]));
      const missing = plan.filter(item => !existingBySku.has(item.sku));
      const pricesByCode = Map.groupBy(existing, item => item.sku.slice(0, item.sku.lastIndexOf('_')));
      for (const item of aiAssets) {
        const current = existingBySku.get(item.sku);
        if (!current || current.mainImg?.url === item.url) continue;
        await tx.image.update({ where: { id: current.mainImgId }, data: { url: item.url } });
        await tx.clothes.update({ where: { sku: item.sku }, data: { description: item.description } });
      }
      if (missing.length === 0) return 'No new SKUs; existing stock preserved.';

      const branches = await tx.branch.findMany({ where: { isActive: true }, orderBy: { code: 'asc' } });
      assert.ok(branches.some(branch => branch.code === 'ONLINE-WH') &&
        branches.some(branch => branch.code !== 'ONLINE-WH'), 'Online warehouse and physical shop required');

      const categories = new Map();
      for (const name of Object.keys(priceFloor)) {
        const category = await tx.category.upsert({ where: { name }, create: { name }, update: {} });
        categories.set(name, category.id);
      }

      for (const item of missing) {
        const prices = new Set(pricesByCode.get(item.code)?.map(variant => variant.price));
        assert.ok(prices.size <= 1, `Existing prices differ for ${item.code}`);
        const price = prices.values().next().value ?? item.price;
        await tx.clothes.create({
          data: {
            sku: item.sku, name: item.name, price, description: item.description,
            category: { connect: { id: categories.get(item.category) } },
            mainImg: { create: { name: item.sku, url: item.url } },
            sizes: { create: item.sizes.map(label => {
              const stocks = branches.map(branch => ({
                branchId: branch.id,
                quantity: 2 + pick(`${item.sku}/${label}/${branch.code}`, 9),
              }));
              return { label, quantity: stocks.reduce((sum, stock) => sum + stock.quantity, 0),
                stocks: { create: stocks } };
            }) },
          },
        });
      }
      return `Created ${missing.length} variants.`;
    }, { timeout: 120000 });
    console.log(result);
  } finally {
    await db.$disconnect();
  }
}

main().catch(error => {
  console.error(error.code ?? (error instanceof assert.AssertionError ? error.message : error.name));
  process.exitCode = 1;
});
