// Builds the Sundus catalogue from Styli's own API, ranked by what actually sells.
//
//   node --env-file=.env src/ingest-styli.js --from-cache    # full build, ~45k
//   node --env-file=.env src/ingest-styli.js --cap 300       # quick trial
//   node --env-file=.env src/ingest-styli.js --leaf w-modest-abaya
//   node --env-file=.env src/ingest-styli.js --refresh       # nightly re-price/re-stock
//
// SIZE
// ----
// `--cap` is the most a single category may hold (default 1500). There is no
// global target and no per-department quota: a category keeps everything it
// has until the cap, and because the keep list is sorted by units sold, the
// cut always lands on the worst sellers.
//
// HOW A PRODUCT IS CHOSEN
// -----------------------
// Enumerate candidates from Styli's public sitemap (free, 119,957 URLs), fetch
// each one's real record, then keep the best by `qtySold` — Styli's own
// units-sold counter. We deliberately fetch MORE candidates than we keep
// (`--oversample`, default 2×) because choosing requires seeing the losers too.
//
// Everything is cached to out/cache/<sku>.json, so a re-run costs nothing for
// products already seen and an interrupted run resumes where it stopped. This
// matters: a full build is ~50 minutes of sequential requests.

import { mkdir, readFile, readdir, writeFile, access } from 'node:fs/promises';
import { join } from 'node:path';
import { productDetail, normalise, demandScore, describe, skuFromUrl } from './styli-api.js';
import { mirrorImage } from './images.js';
import { writeLeaf } from './catalog.js';

const OUT = process.env.OUT_DIR || join(process.cwd(), 'out');
const IMG = join(OUT, 'img');
const CACHE = join(OUT, 'cache');
const SITEMAP = join(process.cwd(), 'all_urls.txt');

/** Politeness. Sequential at ~2/s is the measured ceiling before HTTP 429. */
const DELAY_MS = Number(process.env.DELAY_MS ?? 450);
const GALLERY_IMAGES = 3;
/** Photos come from a CDN with no throttling, so these can run in parallel. */
const IMAGE_CONCURRENCY = Number(process.env.IMAGE_CONCURRENCY ?? 10);

/** Runs `fn` over `items` with a fixed number of workers, preserving order. */
async function pool(items, size, fn) {
  const out = new Array(items.length);
  let next = 0;
  await Promise.all(
    Array.from({ length: Math.min(size, items.length) }, async () => {
      while (next < items.length) {
        const i = next++;
        out[i] = await fn(items[i], i);
      }
    }),
  );
  return out;
}

const arg = (n, d = null) => {
  const i = process.argv.indexOf(`--${n}`);
  return i >= 0 ? process.argv[i + 1] : d;
};
const flag = (n) => process.argv.includes(`--${n}`);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const exists = (p) => access(p).then(() => true, () => false);

/** Matches one URL against a styli-map rule: (any of A) AND (any of B) AND (none of C). */
function matches(url, rule, globalExclude) {
  const u = url.toLowerCase();
  if (globalExclude.some((x) => u.includes(x))) return false;
  if (rule.none?.some((x) => u.includes(x))) return false;
  if (rule.any && !rule.any.some((x) => u.includes(x))) return false;
  if (rule.and && !rule.and.some((x) => u.includes(x))) return false;
  return true;
}

async function cached(sku, { fresh = false, cacheOnly = false } = {}) {
  const f = join(CACHE, `${sku}.json`);
  if (!fresh && (await exists(f))) {
    try { return JSON.parse(await readFile(f, 'utf8')); } catch { /* refetch below */ }
  }
  // --from-cache never calls the source: after a full scan every answer is
  // already on disk, and reaching out would only slow selection to a crawl.
  if (cacheOnly) return null;
  const raw = await productDetail(sku);
  await sleep(DELAY_MS);
  if (!raw) return null;
  await writeFile(f, JSON.stringify(raw));
  return raw;
}

/**
 * Nightly re-price and re-stock of what we already list.
 *
 * Deliberately does NOT touch the sitemap or re-mirror photos. It walks the
 * catalogue we already built and asks Styli what each product costs and how
 * many are left right now, so the app never quotes a stale price or offers a
 * size that has gone. Photos are content-addressed and already on disk, so
 * re-downloading them would be pure waste.
 *
 * Anything that has sold out or been delisted is dropped, and the category is
 * re-sorted — so yesterday's best seller does not stay pinned to the top after
 * it stops selling.
 */
async function refresh() {
  const dir = join(OUT, 'products');
  const files = (await readdir(dir).catch(() => [])).filter((f) => f.endsWith('.json'));
  if (!files.length) {
    console.log('nothing to refresh — run the build first');
    return;
  }
  console.log(`refreshing ${files.length} categories\n`);

  let checked = 0, dropped = 0, repriced = 0;

  // REFRESH_LIMIT caps how many products get re-checked — the CI trial run
  // proves the whole chain (API → rebuild → upload) on a handful of products
  // in two minutes instead of five hours. Unset means everything.
  const refreshLimit = Number(process.env.REFRESH_LIMIT ?? 0);
  let refreshed = 0;

  for (const file of files) {
    const leaf = file.replace(/\.json$/, '');
    const existing = JSON.parse(await readFile(join(dir, file), 'utf8')).products ?? [];
    const updated = [];

    for (const old of existing) {
      if (refreshLimit && refreshed >= refreshLimit) { updated.push(old); continue; }
      refreshed += 1;
      const sku = String(old.id).split('-').pop();
      const raw = await cached(sku, { fresh: true });
      const p = raw && normalise(raw);
      checked += 1;

      if (!p || !p.inStock || !p.priceSar) { dropped += 1; continue; }
      if (p.priceSar !== old.priceSar) repriced += 1;

      updated.push({
        ...old,
        name: p.name,
        priceSar: p.priceSar,
        wasPriceSar: p.wasPriceSar,
        sizes: p.sizes,
        soldOutSizes: p.soldOutSizes,
        stockCount: p.stockCount,
        qtySold: p.qtySold,
        cartNudge: p.cartNudge,
        description: describe(p),
        brand: p.brand,
        details: p.details,
      });
    }

    updated.sort((a, b) => (b.qtySold * 1000 + b.cartNudge * 10) - (a.qtySold * 1000 + a.cartNudge * 10));
    updated.forEach((p, i) => { p.swatch = i % 8; });
    await writeLeaf(OUT, leaf, updated);
    console.log(`  ${leaf.padEnd(22)} ${String(updated.length).padStart(4)} live  (${existing.length - updated.length} dropped)`);
  }

  console.log(`\nchecked ${checked} · dropped ${dropped} sold-out/delisted · ${repriced} price changes`);
}

async function main() {
  if (flag('refresh')) return refresh();

  const map = JSON.parse(await readFile(join(process.cwd(), 'src', 'styli-map.json'), 'utf8'));
  const globalExclude = map._globalExclude ?? [];
  const rules = Object.entries(map).filter(([k, v]) => !k.startsWith('_') && !v._dynamic);

  const urls = (await readFile(SITEMAP, 'utf8')).split('\n').filter(Boolean);
  console.log(`sitemap: ${urls.length} product URLs`);

  const oversample = Number(arg('oversample', '2'));
  const onlyLeaf = arg('leaf');
  const fromCache = flag('from-cache');

  await mkdir(IMG, { recursive: true });
  await mkdir(CACHE, { recursive: true });

  // Candidates per leaf, from the sitemap.
  const candidates = new Map();
  for (const [leaf, rule] of rules) {
    if (onlyLeaf && leaf !== onlyLeaf) continue;
    candidates.set(leaf, urls.filter((u) => matches(u, rule, globalExclude)));
  }

  // Budget: each leaf takes everything it has, up to a ceiling.
  //
  // The old rule divided a fixed total by department (women 60%, men 5%) and
  // then split each department's share EVENLY across its leaves. That is where
  // the repeated numbers came from: 5,000 ÷ 28 set every women's bucket to
  // exactly 258, and 415 ÷ 14 set every men's bucket to 43. Neither figure had
  // anything to do with how much existed or how well it sold — abayas were cut
  // at 258 with 550 sitting in the scan, while قمصان مكتب was handed 258 slots
  // and could only fill 23.
  //
  // A flat ceiling is not clever, but it is honest: it stops only where a
  // bucket is deeper than anyone will scroll, and the cut is always at the
  // worst sellers because the keep list is sorted by units sold.
  const cap = Number(arg('cap', '1500'));
  const budget = new Map();
  for (const [leaf, urls] of candidates) budget.set(leaf, Math.min(cap, urls.length));
  if (onlyLeaf) budget.set(onlyLeaf, Number(arg('total', '60')));

  const planned = [...budget.values()].reduce((a, b) => a + b, 0);
  const atCap = [...budget.values()].filter((n) => n === cap).length;
  console.log(
    `plan: ${planned} slots across ${budget.size} categories ` +
      `(cap ${cap}/leaf, ${atCap} at the cap, oversample ${oversample}×)\n`,
  );

  let done = 0;
  const summary = [];

  for (const [leaf, want] of budget) {
    if (!want) continue;
    // With a full scan on disk, judge EVERY product in the category rather than
    // a sample of it. Sampling means a 900-unit seller is invisible if it fell
    // outside the slice; scanning everything makes the choice a real one.
    const candidateUrls = fromCache
      ? candidates.get(leaf)
      : candidates.get(leaf).slice(0, want * oversample);

    const fetched = [];
    for (const url of candidateUrls) {
      const sku = skuFromUrl(url);
      if (!sku) continue;
      const raw = await cached(sku, { cacheOnly: fromCache });
      const p = raw && normalise(raw);
      // Never list something nobody can buy, and never list it in the wrong
      // department. Styli's own category path is the authority — our keyword
      // rules match the English slug, which puts "coffee graphic t-shirt" in
      // the kitchen and "lash princess mascara" in kids' toys.
      const rightChannel = p && (p.channels.length === 0 || p.channels.includes(leaf[0]));
      if (p && p.inStock && p.priceSar > 0 && rightChannel) fetched.push(p);
      done += 1;
      if (done % 100 === 0) process.stdout.write(`    …${done} fetched\n`);
    }

    // THE CHOICE: best sellers first.
    fetched.sort((a, b) => demandScore(b) - demandScore(a));
    const keep = fetched.slice(0, want);

    // Photos are mirrored in parallel, which the API calls above deliberately
    // are not. Measured: sequential mirroring ran at 0.5 images/sec — about 13
    // minutes per category, or 17+ hours for the full build, making photos the
    // bottleneck rather than the source API. They come from a plain CDN with no
    // rate limiting (unlike the API, which 429s above ~2/sec), so a pool is safe
    // here and brings the build back to roughly an hour.
    const products = await pool(keep, IMAGE_CONCURRENCY, async (p, i) => {
      const imageUrl = await mirrorImage(p.imageUrl, IMG);
      const gallery = [];
      for (const g of p.gallery.slice(0, GALLERY_IMAGES)) {
        const m = await mirrorImage(g, IMG);
        if (m) gallery.push(m);
      }
      return {
        id: `${leaf}-${p.sku}`,
        name: p.name,
        shop: '',
        priceSar: p.priceSar,
        wasPriceSar: p.wasPriceSar,
        availability: 'orderedAbroad',
        sizes: p.sizes,
        soldOutSizes: p.soldOutSizes,
        stockCount: p.stockCount,
        deliveryDays: 7,
        description: describe(p),
        brand: p.brand,
        details: p.details,
        imageUrl,
        gallery: gallery.length ? gallery : imageUrl ? [imageUrl] : [],
        swatch: i % 8,
        sourceUrl: p.sourceUrl,
        qtySold: p.qtySold,
        cartNudge: p.cartNudge,
      };
    });

    await writeLeaf(OUT, leaf, products);
    const sold = products.filter((p) => p.qtySold > 0).length;
    const top = products[0]?.qtySold ?? 0;
    summary.push({ leaf, kept: products.length, from: fetched.length, sold, top });
    console.log(
      `  ${leaf.padEnd(22)} kept ${String(products.length).padStart(4)} of ${String(fetched.length).padStart(4)} ` +
        `| ${sold} with sales data | top seller ${top} sold`,
    );
  }

  const kept = summary.reduce((a, s) => a + s.kept, 0);
  const withSales = summary.reduce((a, s) => a + s.sold, 0);
  console.log(`\n${kept} products written to out/products/`);
  console.log(`${withSales} ranked by real sales data (${((withSales / Math.max(kept, 1)) * 100).toFixed(0)}%)`);
  console.log(`${done} API calls this run (cached ones cost nothing next time)`);
}

main().catch((e) => { console.error(e); process.exit(1); });
