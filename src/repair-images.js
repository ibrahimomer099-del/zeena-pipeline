// Gives a photo back to every product that ended up without one.
//
//   node src/repair-images.js            # repair
//   node src/repair-images.js --dry-run  # report only, touch nothing
//
// WHY THIS EXISTS AS A TOOL RATHER THAN A ONE-OFF
// -----------------------------------------------
// It has happened twice. A build at concurrency 10 left 31 products with no
// photo; a later one left 106. Both times every single source URL answered
// HTTP 200 when asked again — the CDN was shedding load under a parallel
// mirror, not serving dead links. mirrorImage already retries three times, and
// it is still not always enough, because the shedding is bursty and correlated:
// when it fails it tends to fail for a whole run of images at once.
//
// So the repair is a separate, deliberately SEQUENTIAL pass. It is slow and it
// does not care, because it only ever touches the handful that fell through.
// A product with no photo is unsellable — the app paints a coloured swatch
// where the garment should be, and nobody buys that.
//
// It reads the answer out of out/cache, so it costs no Styli API calls at all.
//
// Run it after an ingest, then rebuild:
//   repair-images.js → build-tree.js → build-category-files.js → build-static.js

import { readdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

import { mirrorImage } from './images.js';

const OUT = process.env.OUT_DIR || join(process.cwd(), 'out');
const IMG = join(OUT, 'img');
const DRY = process.argv.includes('--dry-run');

/** The SKU is the trailing digits of the Styli product URL. */
const skuOf = (url) => (url ?? '').match(/(\d+)$/)?.[1] ?? null;

/**
 * Every image URL the cached product detail knows about.
 *
 * `convertedMediaGallery` is the webp set and is empty on a lot of products;
 * the full jpg set lives under `images.mediaGallery`. Missing that fallback is
 * what collapsed galleries to a single photo once before, so both are read here
 * and merged rather than chosen between — for a repair we want every candidate
 * we can get, including ones the ingest would not have tried.
 */
async function sourceGallery(sku) {
  try {
    const raw = JSON.parse(await readFile(join(OUT, 'cache', `${sku}.json`), 'utf8'));
    const d = raw.data ?? raw;
    const urls = [...(d.convertedMediaGallery ?? []), ...(d.images?.mediaGallery ?? [])];
    // De-duplicated but order-preserving: the first entry is the primary shot.
    return [...new Set(urls.filter(Boolean))];
  } catch {
    return [];
  }
}

async function main() {
  const dir = join(OUT, 'products');
  const files = (await readdir(dir)).filter((f) => f.endsWith('.json'));

  // A product can sit in several leaves. Mirror once, apply everywhere — and
  // report honestly in products-fixed terms, not rows-touched terms.
  const repaired = new Map(); // sku -> { imageUrl, gallery }
  const noCandidate = [];
  const stillFailing = [];
  let rowsPatched = 0;
  let filesTouched = 0;
  let productsAffected = 0;

  for (const f of files) {
    const path = join(dir, f);
    const raw = JSON.parse(await readFile(path, 'utf8'));
    const products = raw.products ?? [];
    let dirty = false;

    for (const p of products) {
      if (p.imageUrl) continue;
      productsAffected += 1;

      const sku = skuOf(p.sourceUrl);
      if (!sku) { noCandidate.push(p.id); continue; }

      if (!repaired.has(sku)) {
        const urls = await sourceGallery(sku);
        if (!urls.length) { noCandidate.push(p.id); repaired.set(sku, null); continue; }

        if (DRY) { repaired.set(sku, { imageUrl: '(dry-run)', gallery: [] }); }
        else {
          // Sequential on purpose — see the header. Whole gallery, so the
          // product page pages through more than one frame.
          const stored = [];
          for (const u of urls.slice(0, 6)) {
            const s = await mirrorImage(u, IMG, '/img');
            if (s) stored.push(s);
          }
          if (!stored.length) { stillFailing.push({ id: p.id, sku, tried: urls.length }); repaired.set(sku, null); continue; }
          repaired.set(sku, { imageUrl: stored[0], gallery: stored });
        }
      }

      const fix = repaired.get(sku);
      if (!fix) continue;
      if (!DRY) {
        p.imageUrl = fix.imageUrl;
        if (fix.gallery.length) p.gallery = fix.gallery;
        dirty = true;
      }
      rowsPatched += 1;
    }

    if (dirty && !DRY) {
      await writeFile(path, JSON.stringify(raw));
      filesTouched += 1;
    }
  }

  const fixedSkus = [...repaired.values()].filter(Boolean).length;
  console.log(`[repair] ${productsAffected} product rows had no photo`);
  console.log(`[repair] ${fixedSkus} distinct SKUs repaired, ${rowsPatched} rows patched across ${filesTouched} leaf files`);
  if (stillFailing.length) {
    console.log(`[repair] ${stillFailing.length} still failing after retries:`);
    for (const s of stillFailing.slice(0, 10)) console.log(`           ${s.id} (sku ${s.sku}, ${s.tried} urls tried)`);
  }
  if (noCandidate.length) {
    console.log(`[repair] ${noCandidate.length} rows had no usable source URL in out/cache`);
  }
  if (DRY) console.log('[repair] dry run — nothing written');
  else console.log('[repair] now run: build-tree.js → build-category-files.js → build-static.js');
}

main().catch((e) => { console.error(e); process.exit(1); });
