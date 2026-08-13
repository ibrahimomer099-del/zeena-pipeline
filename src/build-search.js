// Builds the search index: one small static file per word.
//
//   node src/build-search.js
//
// Run after the ingest, before build-static/upload. Writes out/static/search/.
//
// WHY THIS SHAPE
// --------------
// There is no server — the catalogue is static files on object storage, and
// search has to live within that. Shipping one big index to the phone would
// cost megabytes of Sudanese mobile data before the first result; asking the
// phone to scan leaf files means downloading the catalogue to search it.
//
// So the index is inverted and sharded by word: `search/فستان.json` holds the
// products whose text contains فستان, best sellers first, capped at 200. A
// query costs one ~10KB fetch per word. The app intersects words client-side.
//
// WHAT GETS INDEXED per product
//   - the Arabic name                     (فستان, أحمر, مطرزة…)
//   - the description = brand · colour   (اوكيما, أسود…)
//   - the English URL slug               (okema, matte, lipstick, black…)
//   - its leaf/category names, ar + en   (عبايات, Abayas…)
// The last one is what makes plurals work without a stemmer: product names say
// فستان, the category says فساتين — a shopper types either and both land.
//
// Rows are [id, rowIndex, qtySold]. The id encodes the leaf, and rowIndex is
// the product's position in the full leaf file, so the app can compute which
// 60-product page file to fetch for full details: floor(rowIndex/60)*60.
//
// NORMALISATION MUST MATCH THE APP. The same rules live in Dart in
// sundus/lib/data/sources/api_source.dart (searchTokens). Change one, change
// both, or queries stop matching the shards they need.

import { mkdir, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

const OUT = process.env.OUT_DIR || join(process.cwd(), 'out');
const CAP = 200; // per shard, ranked by qtySold — nobody reads result #201

const AR_STOP = new Set(['من', 'مع', 'في', 'على', 'عن', 'الى', 'او', 'ال', 'بدون', 'ذو', 'ذات', 'لل', 'انه', 'هذا', 'هذه']);
const EN_STOP = new Set(['the', 'and', 'with', 'for', 'from', 'product', 'women', 'womens', 'men', 'mens', 'kids', 'kid', 'boys', 'girls', 'baby', 'new']);

/** Mirrors `searchTokens` in the app — keep the two in lockstep. */
export function tokens(text) {
  const out = new Set();
  const norm = String(text ?? '')
    .toLowerCase()
    .replace(/[أإآٱ]/g, 'ا')
    .replace(/ة/g, 'ه')
    .replace(/[ىئ]/g, 'ي')
    .replace(/ؤ/g, 'و')
    .replace(/[ً-ْـ]/g, ''); // diacritics, tatweel
  for (const t of norm.split(/[^a-z0-9ء-ي]+/)) {
    if (!t || /^\d+$/.test(t)) continue;
    const arabic = /[ء-ي]/.test(t);
    if (arabic ? t.length < 2 : t.length < 3) continue;
    if (arabic ? AR_STOP.has(t) : EN_STOP.has(t)) continue;
    out.add(t);
    // الفستان → فستان as well, so the definite article never decides a miss.
    if (arabic && t.startsWith('ال') && t.length > 4) out.add(t.slice(2));
  }
  return out;
}

/** leaf id → the words of its own name and its parents', both languages. */
function leafVocabulary(tree) {
  const vocab = new Map();
  for (const ch of tree.channels) {
    for (const cat of ch.categories) {
      for (const sub of cat.subs) {
        vocab.set(sub.id, `${sub.name} ${sub.nameEn ?? ''} ${cat.name} ${cat.nameEn ?? ''}`);
      }
    }
  }
  return vocab;
}

async function main() {
  const tree = JSON.parse(await readFile(join(OUT, 'tree.json'), 'utf8'));
  const vocab = leafVocabulary(tree);

  // token → Map(sku → row), so a product carried by several leaves appears
  // once per word, through its strongest listing.
  const index = new Map();

  const dir = join(OUT, 'products');
  let products = 0;
  for (const f of await readdir(dir)) {
    if (!f.endsWith('.json')) continue; // skips the cat/ directory too
    const leaf = f.replace(/\.json$/, '');
    if (!vocab.has(leaf)) continue; // not served — orphans must not be findable
    const rows = JSON.parse(await readFile(join(dir, f), 'utf8')).products ?? [];

    rows.forEach((p, rowIndex) => {
      products += 1;
      const slug = (p.sourceUrl ?? '')
        .split('/').pop()
        .replace(/^product-/, '')
        .replace(/-?\d+$/, ''); // the trailing SKU is noise
      const words = tokens(`${p.name} ${p.description ?? ''} ${slug} ${vocab.get(leaf)}`);
      const sku = String(p.id).split('-').pop();
      const qty = p.qtySold ?? 0;

      for (const w of words) {
        let bySku = index.get(w);
        if (!bySku) index.set(w, (bySku = new Map()));
        const prev = bySku.get(sku);
        if (!prev || qty > prev[2]) bySku.set(sku, [p.id, rowIndex, qty]);
      }
    });
  }

  const searchDir = join(OUT, 'static', 'search');
  await rm(searchDir, { recursive: true, force: true }); // stale words must die
  await mkdir(searchDir, { recursive: true });

  let files = 0;
  let rowsWritten = 0;
  for (const [word, bySku] of index) {
    const rows = [...bySku.values()]
      .sort((a, b) => b[2] - a[2])
      .slice(0, CAP);
    await writeFile(join(searchDir, `${word}.json`), JSON.stringify(rows));
    files += 1;
    rowsWritten += rows.length;
  }

  console.log(`[search] ${products} product rows → ${files} word shards, ${rowsWritten} entries`);

  // The words a shopper will actually try. A regression here is a broken
  // search box regardless of what the totals above say.
  for (const probe of ['فستان', 'فساتين', 'عبايه', 'عبايات', 'جينز', 'شنط', 'عطور', 'احمر', 'اسود', 'ستايلي', 'dress', 'abaya', 'lipstick', 'black']) {
    const n = index.get(probe)?.size ?? 0;
    console.log(`  ${probe.padEnd(10)} ${n ? Math.min(n, CAP) : 'MISS'}`);
  }
}

// Only when executed, not when imported — the parity test imports `tokens`
// from here, and importing must not silently rebuild the index.
if (process.argv[1] && import.meta.url.endsWith(process.argv[1].split('/').pop())) {
  main().catch((e) => { console.error(e); process.exit(1); });
}
