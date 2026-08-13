// Writes the catalogue in the shape the app reads.
//
// Split deliberately into one small tree file plus one file per leaf, rather
// than a single big blob. Opening the app should download kilobytes, not the
// whole catalogue — on a Sudanese mobile connection that difference is the
// difference between usable and not. It also means re-ingesting one category
// rewrites one file.

import { mkdir, writeFile, readFile } from 'node:fs/promises';
import { join } from 'node:path';

export async function writeTree(outDir, channels) {
  await mkdir(outDir, { recursive: true });
  await writeFile(
    join(outDir, 'tree.json'),
    JSON.stringify({ version: 1, generatedAt: new Date().toISOString(), channels }, null, 2),
  );
}

export async function writeLeaf(outDir, subId, products) {
  const dir = join(outDir, 'products');
  await mkdir(dir, { recursive: true });
  await writeFile(
    join(dir, `${subId}.json`),
    JSON.stringify({ subcategoryId: subId, count: products.length, products }, null, 2),
  );
}

export async function readLeaf(outDir, subId) {
  try {
    const raw = await readFile(join(outDir, 'products', `${subId}.json`), 'utf8');
    return JSON.parse(raw).products ?? [];
  } catch {
    return [];
  }
}

/**
 * Source record → the app's Product shape.
 *
 * Only `priceSar` crosses over. Conversion to SDG stays in the app's repository,
 * so the rate is one number in one place and a re-ingest never bakes yesterday's
 * exchange rate into the catalogue.
 */
export function toAppProduct(p, { subId, index, imageUrl, gallery }) {
  return {
    id: `${subId}-${p.sourceId || index}`,
    name: p.name,
    shop: 'مستورد',
    priceSar: p.priceSar,
    wasPriceSar: p.wasPriceSar ?? null,
    availability: 'orderedAbroad',
    sizes: p.sizes ?? [],
    soldOutSizes: [],
    stockCount: null,
    deliveryDays: 7,
    description: p.description ?? '',
    imageUrl: imageUrl ?? null,
    gallery: gallery ?? [],
    swatch: index % 8,
    sourceUrl: p.sourceUrl,
  };
}
