import { Request, Response } from 'express';
import { createHash } from 'node:crypto';
import { pipeline } from '@huggingface/transformers';
import { prisma } from '..';

const MODEL = 'Xenova/paraphrase-multilingual-MiniLM-L12-v2';
// Previous search used OpenAI embeddings (1536 dimensions) and Pinecone.
// Keep its existing index for comparison; this local 384-dimension model cannot reuse those vectors.
const SCORE_THRESHOLD = 0.45;
const MAX_QUERY_LENGTH = 200;

// Broad shopping intents are merchandising cues, not product-name matches.
const intentCategories = new Map<string, string[]>([
  ['winter', ['Knitwear', 'Jackets', 'Long sleeves', 'Pants']],
  ['autumn', ['Jackets', 'Long sleeves', 'Knitwear', 'Pants']],
  ['summer', ['Shorts', 'T-shirts', 'Dresses', 'Blouses']],
  ['spring', ['Blouses', 'Dresses', 'Long sleeves', 'Jackets']],
  ['beach', ['Shorts', 'T-shirts', 'Dresses']],
  ['events', ['Dresses', 'Blouses', 'Pants', 'Jackets']],
  ['date', ['Dresses', 'Blouses', 'Knitwear', 'Pants']],
  ['school', ['T-shirts', 'Pants', 'Long sleeves', 'Jackets']],
  ['work', ['Pants', 'Blouses', 'Jackets', 'Long sleeves']],
  ['relax', ['T-shirts', 'Knitwear', 'Shorts', 'Long sleeves']],
]);
const intentDescriptions = new Map<string, string>([
  ['winter', 'Warm layers for cold weather'], ['autumn', 'Transitional layers for cool fall days'],
  ['summer', 'Lightweight outfits for hot weather'], ['spring', 'Light layers for mild weather'],
  ['beach', 'Casual clothes for a seaside holiday'], ['events', 'Dressy outfits for special occasions'],
  ['date', 'Smart casual outfits for a date night'], ['school', 'Practical everyday campus outfits'],
  ['work', 'Smart office outfits'], ['relax', 'Comfortable casual outfits for downtime'],
]);

function loadEncoder() {
  return pipeline('feature-extraction', MODEL, { device: 'cpu', dtype: 'q8' });
}
let encoder: ReturnType<typeof loadEncoder> | undefined;
let cache: { key: string; pending: Promise<number[][]> } | undefined;

export async function embed(input: string | string[]) {
  encoder ??= loadEncoder().catch(error => {
    encoder = undefined;
    throw error;
  });
  const model = await encoder;
  return (await model(input, { pooling: 'mean', normalize: true })).tolist() as number[][];
}

export async function catalogVectors(texts: string[]) {
  const key = createHash('sha256').update(JSON.stringify(texts)).digest('hex');
  if (cache?.key === key) return cache.pending;
  const pending = (async () => {
    const vectors: number[][] = [];
    for (let start = 0; start < texts.length; start += 16) {
      vectors.push(...await embed(texts.slice(start, start + 16)));
    }
    return vectors;
  })();
  cache = { key, pending };
  try {
    return await pending;
  } catch (error) {
    if (cache?.pending === pending) cache = undefined;
    throw error;
  }
}

export const semanticSearch = async (req: Request, res: Response) => {
  const query = typeof req.body?.query === 'string' ? req.body.query.trim() : '';
  if (!query || query.length > MAX_QUERY_LENGTH) {
    return res.status(400).json({ message: 'Enter a search query of 1–200 characters.' });
  }

  if (!/^[a-z\d\p{P}\s]+$/iu.test(query) || !/[a-z]/i.test(query)) {
    return res.status(400).json({ message: 'Enter your AI search in English.' });
  }

  try {
    const products = await prisma.clothes.findMany({
      orderBy: { id: 'asc' },
      include: { category: true, mainImg: true, extraImgs: true, sizes: true, features: true },
    });
    if (products.length === 0) return res.json([]);

    const texts = products.map(product => [
      product.name, product.category.name,
      product.material, product.information,
      /^Demo .*variant\./i.test(product.description) ? '' : product.description,
    ].filter(Boolean).join('. '));
    const uniqueTexts = [...new Set(texts)];
    const vectors = await catalogVectors(uniqueTexts);
    const vectorByText = new Map(uniqueTexts.map((value, index) => [value, vectors[index]]));
    const normalized = query.toLowerCase();
    const intent = normalized === 'workl' ? 'work' : normalized;
    const preferred = intentCategories.get(intent);
    const [requested] = await embed(intentDescriptions.get(intent) ?? query);
    const ranked = products.map((product, index) => {
      const score = vectorByText.get(texts[index])!.reduce((sum, value, i) => sum + value * requested[i], 0);
      return { product, score, tier: preferred?.indexOf(product.category.name) ?? -1 };
    }).filter(result => preferred ? result.tier >= 0 : result.score >= SCORE_THRESHOLD)
      .sort((a, b) => a.tier - b.tier || b.score - a.score || a.product.id - b.product.id);
    return res.json(ranked.map(result => result.product));
  } catch (error) {
    console.error('Semantic search unavailable:', error instanceof Error ? error.name : 'UnknownError');
    return res.status(503).json({ message: 'Semantic search is temporarily unavailable.' });
  }
};
