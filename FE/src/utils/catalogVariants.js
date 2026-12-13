import assortment from "./catalogAssortment.json" with { type: "json" };

// Keep the numerical product ID for orders. Group only the colour SKUs created by the demo seed.
export function catalogVariant(product) {
  const imageUrl = product?.mainImg?.url ?? '';
  // The older demo API omits sku; our generated assets embed it in the URL.
  const imageSku = /^\/demo-catalog-v2\/variants\/(\d{5}_00_[a-z]+)\.(?:png|jpe?g|webp)$/.exec(imageUrl)?.[1];
  const sku = product?.sku ?? imageUrl.split('#')[1] ?? imageSku;
  const match = /^(\d{5}_00)_([a-z]+)$/.exec(sku ?? '');
  return match ? { family: match[1], colour: match[2] } : null;
}

// Exclude visible branding and busy graphics from discovery without removing historical SKUs.
const excludedFamilies = new Set([
  '06648_00', '01874_00', '00592_00', '02060_00', '14415_00',
  '03745_00', '06675_00', '01048_00', '02757_00', '01518_00',
  '13562_00', '02783_00', '04430_00',
  ...assortment.retiredFamilies,
]);

export function isOfferedColour(product) {
  const variant = catalogVariant(product);
  if (!variant) return true;
  const palette = assortment.colours[variant.family];
  return !excludedFamilies.has(variant.family) && (!palette || palette.includes(variant.colour));
}

export function isDiscoverable(product) {
  if (isRetiredCategory(product)) return false;
  return catalogVariant(product) ? isOfferedColour(product) : !isLegacyDemo(product);
}

export function catalogRepresentatives(products) {
  const families = new Map();
  for (const product of products) {
    const key = catalogVariant(product)?.family ?? product.id;
    const current = families.get(key);
    // Prefer an image verified for the displayed colour over a shared style reference.
    const hasColourImage = product.description?.startsWith('Demo ') &&
      !product.description.includes('not the selected color');
    const currentUsesReference = current?.description?.includes('not the selected color');
    if (!current || (hasColourImage && currentUsesReference)) families.set(key, product);
  }
  return [...families.values()];
}

export const colourLabel = colour => colour[0].toUpperCase() + colour.slice(1);

const legacyDemoNames = new Set([
  'Black long-sleeve top', 'Red sports top', 'Pink crew-neck T-shirt',
  'Burgundy cropped T-shirt', 'Peach sleeveless shirt', 'Navy graphic long-sleeve top',
  'Purple raglan T-shirt', 'Black graphic T-shirt',
]);

export function isLegacyDemo(product) {
  return !catalogVariant(product) && legacyDemoNames.has(product.name);
}

export function shopProductName(product) {
  if (isLegacyDemo(product)) return `${product.name} [No Support]`;
  const colour = catalogVariant(product)?.colour;
  const prefix = colour ? `${colour} ` : '';
  return prefix && product.name.toLowerCase().startsWith(prefix) ? product.name.slice(prefix.length) : product.name;
}

export function isRetiredCategory(product) {
  return ["Mock-neck tops", "Sleeveless tops"].includes(product.category?.name);
}

export function sortByColourCoverage(cards, catalog) {
  const coverage = new Map();
  for (const item of catalog) {
    const variant = catalogVariant(item);
    if (!variant || !isDiscoverable(item) || !item.mainImg?.url ||
      !item.description?.startsWith('Demo ') || item.description.includes('not the selected color')) continue;
    const colours = coverage.get(variant.family) ?? new Set();
    colours.add(variant.colour);
    coverage.set(variant.family, colours);
  }
  const score = item => coverage.get(catalogVariant(item)?.family)?.size ?? 0;
  return [...cards].sort((a, b) => score(b) - score(a));
}

const descriptions = {
  Blouses: 'A blouse for everyday styling, easy to pair with trousers or skirts.',
  Dresses: 'A dress for everyday outfits or more dressed-up occasions.',
  Jackets: 'A jacket for layering over tees or knitwear.',
  Knitwear: 'A knit layer for cooler days.',
  'Long sleeves': 'A long-sleeve top to wear on its own or under a jacket.',
  Pants: 'Full-length trousers for everyday styling.',
  Shorts: 'Shorts for casual outfits and warmer days.',
  'T-shirts': 'A short-sleeve tee for everyday wear and layering.',
};

export function productDescription(product) {
  return catalogVariant(product)
    ? descriptions[product.category?.name] ?? 'An easy-to-style piece for everyday wear.'
    : product.description;
}

export function productMaterials(product) {
  const material = product.material?.trim();
  if (material && !/\b(AI|demo|reference|estimated)\b/i.test(material)) return material;
  if (/\b(denim|jeans)\b/i.test(product.name)) return 'Denim. Fibre composition not specified.';
  if (product.category?.name === 'Knitwear') return 'Knit fabric. Fibre composition not specified.';
  return 'Fibre composition not specified.';
}


const recentlyViewedKey = 'moda.recentlyViewed.v1';

export function readRecentlyViewed() {
  try {
    const history = JSON.parse(localStorage.getItem(recentlyViewedKey) || '[]');
    return Array.isArray(history) ? history.slice(0, 12).filter(item =>
      Number.isSafeInteger(item?.id) && typeof item.family === 'string'
    ) : [];
  } catch {
    return [];
  }
}

export function recordRecentlyViewed(product) {
  if (!Number.isSafeInteger(product?.id) || !isDiscoverable(product)) return;
  const family = catalogVariant(product)?.family ?? String(product.id);
  const history = readRecentlyViewed().filter(item => item.family !== family);
  try {
    localStorage.setItem(recentlyViewedKey, JSON.stringify([{ id: product.id, family }, ...history].slice(0, 12)));
  } catch {
    // Browsing still works when storage is unavailable.
  }
}
