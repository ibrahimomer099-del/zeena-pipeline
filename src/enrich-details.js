// Gives every already-built product its brand and spec sheet.
//
//   node src/enrich-details.js            # patch out/products in place
//   node src/enrich-details.js --dry-run  # count only
//
// One-off backfill for a catalogue built before rows carried `brand` and
// `details`. Reads each product's cached API payload — zero API calls — and
// patches the leaf files. Future ingests and refreshes carry the fields
// natively (styli-api normalise → ingest-styli), so this script matters until
// the next full ingest and is harmless after it.
//
// Run afterwards: build-dynamic → build-tree → build-category-files →
// build-static → build-search, then upload.

import { readdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

import { detailsOf } from './styli-api.js';

const OUT = process.env.OUT_DIR || join(process.cwd(), 'out');
const DRY = process.argv.includes('--dry-run');

const skuOf = (id) => String(id).split('-').pop();

async function main() {
  const dir = join(OUT, 'products');
  const files = (await readdir(dir)).filter((f) => f.endsWith('.json'));

  // sku → {brand, details}, read once however many leaves carry the product.
  const bySku = new Map();
  let rows = 0;
  let patched = 0;
  let noCache = 0;
  let withDetails = 0;

  for (const f of files) {
    const path = join(dir, f);
    const raw = JSON.parse(await readFile(path, 'utf8'));
    let dirty = false;

    for (const p of raw.products ?? []) {
      rows += 1;
      const sku = skuOf(p.id);
      if (!bySku.has(sku)) {
        try {
          const r = JSON.parse(
            await readFile(join(OUT, 'cache', `${sku}.json`), 'utf8'),
          );
          bySku.set(sku, {
            brand: String(r.brand ?? '').trim(),
            details: detailsOf(r),
          });
        } catch {
          bySku.set(sku, null);
        }
      }
      const info = bySku.get(sku);
      if (!info) { noCache += 1; continue; }

      if (!DRY) {
        p.brand = info.brand;
        p.details = info.details;
        dirty = true;
      }
      patched += 1;
      if (info.details.length) withDetails += 1;
    }

    if (dirty && !DRY) await writeFile(path, JSON.stringify(raw));
  }

  console.log(`[details] ${rows} rows: ${patched} patched, ${withDetails} with a spec sheet, ${noCache} without cache`);
  if (DRY) console.log('[details] dry run — nothing written');
}

main().catch((e) => { console.error(e); process.exit(1); });
