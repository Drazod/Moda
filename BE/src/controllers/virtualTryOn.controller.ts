import { Request, Response } from 'express';
import sharp from 'sharp';
import axios from 'axios';
import { validateHumanImage } from '../utils/imageValidation';
import { prisma } from '..';
import { catalogVectors, embed } from './search.controller';

const genlook = 'https://api.genlook.app/tryon/v1';
// Legacy Gemini flow accepted a garment URL from the browser and generated one item from a prompt.
// GenLook now uses catalog-verified SKU IDs; keep the old provider history in Git, not as active code.
const tops = ['Blouses', 'Jackets', 'Knitwear', 'Long sleeves', 'T-shirts'];
const bottoms = ['Pants', 'Shorts'];
const singleOnly = ['Dresses'];
const menswear = new Set(['04335', '09915']);
const menswearCategories = new Set(['T-shirts', 'Pants', 'Shorts']);

function matchesAudience(item: Garment, audience: string) {
  if (audience === 'all') return true;
  const curated = menswear.has(item.sku!.split('_')[0]);
  if (audience === 'men') return curated || menswearCategories.has(item.category.name);
  return !curated && !/\bmen's/i.test(item.name);
}

const occasions = {
  everyday: ['versatile crew-neck top or casual everyday layer', 'everyday straight jeans or casual chinos'],
  'going-out': ['dressy fitted top, refined blouse or smart jacket', 'tailored trousers or dark straight jeans for an evening out'],
  work: ['office blouse, collared top or smart tailored jacket', 'office tailored trousers, wide-leg trousers or smart chinos'],
  relax: ['soft relaxed T-shirt, loose knit or comfortable long sleeve', 'comfortable relaxed jeans, cargo pants or athletic shorts'],
  beach: ['lightweight short-sleeve T-shirt or airy blouse for hot weather', 'lightweight shorts for the beach or airy wide-leg trousers'],
} as const;

const pending = new Set<number>();

const catalogInclude = { mainImg: true, category: true } as const;
type Garment = Awaited<ReturnType<typeof getCatalog>>[number];

function getCatalog() {
  return prisma.clothes.findMany({
    where: { sku: { not: null }, category: { name: { in: [...tops, ...bottoms, ...singleOnly] } } },
    include: catalogInclude,
    orderBy: { id: 'asc' },
  });
}

function supported(product: Garment) {
  return Boolean(product.mainImg?.url && product.sku &&
    !product.description.includes('not the selected color'));
}

async function preparePhoto(file: Express.Multer.File | undefined) {
  if (!file) throw new Error('Add a JPG or PNG photo.');
  const image = sharp(file.buffer, { limitInputPixels: 20000000 }).rotate();
  const metadata = await image.metadata();
  if (!['jpeg', 'png'].includes(metadata.format ?? '') ||
      (metadata.width ?? 0) < 200 || (metadata.height ?? 0) < 200) {
    throw new Error('Use a JPG or PNG photo at least 200 × 200 pixels.');
  }
  return image.resize(1280, 1280, { fit: 'inside', withoutEnlargement: true }).jpeg().toBuffer();
}

export const stylist = async (req: Request, res: Response) => {
  const mode = req.body.mode;
  if (mode !== 'upper' && mode !== 'outfit') return res.status(400).json({ error: 'Choose a photo mode.' });
  let photo: Buffer;
  try {
    photo = await preparePhoto(req.file);
  } catch {
    return res.status(400).json({ error: 'Add a readable JPG or PNG photo at least 200 × 200 pixels.' });
  }
  try {
    const pose = await validateHumanImage(photo, mode === 'outfit');
    if (!pose.isValid) return res.status(422).json({ error: pose.reason });
    const audience = req.body.audience ?? 'all';
    const key = req.body.preference ?? 'everyday';
    if (!['all', 'men', 'women'].includes(audience) || !Object.prototype.hasOwnProperty.call(occasions, key)) {
      return res.status(400).json({ error: 'Choose a supported style and clothing collection.' });
    }
    const garments = (await getCatalog()).filter(supported);
    const names = garments.map(item => [item.name, item.category.name, item.material, item.information].filter(Boolean).join('. '));
    const [vectors, queries] = await Promise.all([
      catalogVectors(names), embed([...occasions[key as keyof typeof occasions]]),
    ]);
    const select = (categories: string[], limit: number, query: number[]) => {
      const families = new Set<string>();
      return garments.map((item, i) => ({
        item,
        score: vectors[i].reduce((sum, value, j) => sum + value * query[j], 0) +
          (key === 'beach' && (['T-shirts', 'Shorts'].includes(item.category.name) || /wide-leg/i.test(item.name)) ? 0.2 : 0) +
          (key === 'work' && item.category.name === 'Pants' ? 0.12 : 0),
      })).filter(result => categories.includes(result.item.category.name) &&
        matchesAudience(result.item, audience))
        .sort((a, b) => b.score - a.score || a.item.id - b.item.id)
        .filter(({ item }) => {
          const family = item.sku!.replace(/_[^_]+$/, '');
          if (families.has(family)) return false;
          families.add(family);
          return true;
        }).slice(0, limit).map(result => result.item);
    };
    return res.json([...select(tops, mode === 'upper' ? 6 : 3, queries[0]),
      ...select(bottoms, mode === 'outfit' ? 3 : 0, queries[1])]);
  } catch (error) {
    console.error('Stylist failed:', error instanceof Error ? error.message : 'UnknownError');
    return res.status(503).json({ error: 'Stylist is temporarily unavailable.' });
  }
};

class ProviderError extends Error {
  constructor(readonly status: number) { super('GenLook request failed'); }
}

export const virtualTryOn = async (req: Request, res: Response) => {
  const mode = req.body.mode;
  let ids: unknown;
  try { ids = JSON.parse(req.body.productIds); } catch { /* handled below */ }
  if (!Array.isArray(ids) || ids.some(id => !Number.isSafeInteger(id) || id <= 0) ||
      !((mode === 'upper' || mode === 'single') && ids.length === 1 || mode === 'outfit' && ids.length === 2) ||
      new Set(ids).size !== ids.length) {
    return res.status(400).json({ error: 'Select the required Shop products.' });
  }
  const key = process.env.GENLOOK_API_KEY?.trim();
  const userId = req.user!.id;
  if (!key) return res.status(503).json({ error: 'Try On is not configured on the local server.' });
  if (pending.has(userId)) return res.status(409).json({ error: 'A try-on is already running.' });
  pending.add(userId);
  try {
    let image: Buffer;
    try { image = await preparePhoto(req.file); }
    catch { return res.status(400).json({ error: 'Add a readable JPG or PNG photo at least 200 × 200 pixels.' }); }
    const garments = (await getCatalog()).filter(item => ids.includes(item.id) && supported(item));
    const topCount = garments.filter(item => tops.includes(item.category.name)).length;
    if (garments.length !== ids.length || (mode !== 'single' && topCount !== 1) ||
        (mode === 'outfit' && !garments.some(item => bottoms.includes(item.category.name)))) {
      return res.status(422).json({ error: 'Choose supported items with an image of the selected colour.' });
    }
    const pose = await validateHumanImage(image, mode === 'outfit' || topCount === 0);
    if (!pose.isValid) return res.status(422).json({ error: pose.reason });
    const products = garments.map(item => {
      const url = new URL(item.mainImg!.url, process.env.TRYON_ASSET_ORIGIN || 'https://moda-local-demo.vercel.app');
      url.hash = '';
      if (url.protocol !== 'https:') throw new Error('GenLook requires HTTPS garment assets');
      return { externalId: item.sku, title: item.name, images: [{ source: { url: url.href } }] };
    });
    const call = async (path: string, body: FormData | string, timeout: number) => {
      const response = await fetch(genlook + path, {
        method: 'POST',
        headers: { 'x-api-key': key, ...(typeof body === 'string' && { 'Content-Type': 'application/json' }) },
        body, signal: AbortSignal.timeout(timeout),
      });
      if (!response.ok) throw new ProviderError(response.status);
      return response.json();
    };
    // Check provider-reachable assets before uploading the person or spending credit.
    await Promise.all(products.map(async product => {
      const asset = await fetch(product.images[0].source.url, {
        method: 'HEAD', signal: AbortSignal.timeout(10000),
      });
      if (!asset.ok || !asset.headers.get('content-type')?.startsWith('image/')) {
        throw new Error('Product image is not publicly available');
      }
    }));
    const form = new FormData();
    form.append('file', new Blob([Uint8Array.from(image)], { type: 'image/jpeg' }), 'photo.jpg');
    form.append('crop', 'false');
    form.append('requirePerson', 'true');
    form.append('keepForDays', '1');
    const { imageId } = await call('/images/upload', form, 25000);
    if (typeof imageId !== 'string') throw new Error('Missing GenLook photo ID');
    // One generation request. Do not retry a POST that may already have consumed credit.
    const result = await call('/try-on/sync', JSON.stringify({
      person: { image: { source: { id: imageId } } }, products,
      output: { aiLabel: false },
    }), 100000);
    if (typeof result.resultImageUrl !== 'string' || !result.resultImageUrl.startsWith('https://')) {
      throw new Error('Missing GenLook result');
    }
    // Deliver a browser-readable copy for local history even if the result host disallows CORS.
    try {
      const copy = await axios.get<ArrayBuffer>(result.resultImageUrl, {
        responseType: 'arraybuffer', timeout: 8000, maxContentLength: 10 * 1024 * 1024,
      });
      const type = String(copy.headers['content-type'] ?? '').split(';')[0];
      if (['image/jpeg', 'image/png', 'image/webp'].includes(type)) {
        return res.json({ resultImageUrl: `data:${type};base64,${Buffer.from(copy.data).toString('base64')}` });
      }
    } catch { /* A completed generation is still valid if copying it fails. */ }
    return res.json({ resultImageUrl: result.resultImageUrl });
  } catch (error) {
    const status = error instanceof ProviderError ? error.status : 0;
    console.error('GenLook try-on failed:', status || (error instanceof Error ? error.name : 'UnknownError'));
    if (status === 402) return res.status(402).json({ error: 'Try On has no available credits.' });
    if (status === 400 || status === 422) return res.status(422).json({ error: 'Try On could not use the photo or the selected items.' });
    if (status === 429) return res.status(429).json({ error: 'Try On is busy. Wait before trying again.' });
    return res.status(502).json({ error: 'No result was confirmed. Check the generation status before retrying.' });
  } finally {
    pending.delete(userId);
  }
};
