// Fills the الأكثر مبيعاً sections from the catalogue we already built.
//
//   node src/build-dynamic.js
//
// Costs nothing — no API calls. Every product already carries `qtySold`, Styli's
// own units-sold counter, so this is a re-read and a sort of what is on disk.
// Run it after every ingest or refresh.
//
// Why a section rather than just sorting each category: only about 1 in 5
// products has a sales figure at all (Styli's sitemap is full of dormant stock
// that never sells and so never gets a counter). Spread across 82 categories
// those winners are diluted. Collected into one section per channel, a shopper
// opening النساء lands on a screen where EVERY item is known to sell.

import { readdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { writeLeaf } from './catalog.js';

const OUT = process.env.OUT_DIR || join(process.cwd(), 'out');
const PER_CHANNEL = Number(process.env.BESTSELLER_COUNT ?? 120);

const CHANNELS = {
  w: 'النساء',
  b: 'الجمال',
  k: 'أطفال',
  m: 'الرجال',
  h: 'المنزل',
};

async function main() {
  const dir = join(OUT, 'products');
  const files = (await readdir(dir)).filter((f) => f.endsWith('.json'));

  const byChannel = new Map(Object.keys(CHANNELS).map((c) => [c, []]));

  for (const f of files) {
    const leaf = f.replace(/\.json$/, '');
    // Never fold a bestsellers section back into itself on a re-run.
    if (leaf.includes('-bestsellers')) continue;

    const ch = leaf[0];
    if (!byChannel.has(ch)) continue;

    const { products = [] } = JSON.parse(await readFile(join(dir, f), 'utf8'));
    for (const p of products) {
      if (p.qtySold > 0) byChannel.get(ch).push(p);
    }
  }

  console.log('=== الأكثر مبيعاً — built from real sales figures ===\n');

  for (const [ch, name] of Object.entries(CHANNELS)) {
    const pool = byChannel.get(ch);
    pool.sort((a, b) => b.qtySold - a.qtySold || b.cartNudge - a.cartNudge);

    // Same product can sit in two categories; show it once.
    const seen = new Set();
    const picked = [];
    for (const p of pool) {
      const sku = String(p.id).split('-').pop();
      if (seen.has(sku)) continue;
      seen.add(sku);
      picked.push({ ...p, id: `${ch}-bestsellers-all-${sku}`, swatch: picked.length % 8 });
      if (picked.length >= PER_CHANNEL) break;
    }

    await writeLeaf(OUT, `${ch}-bestsellers-all`, picked);

    const top = picked[0];
    console.log(
      `  ${name.padEnd(8)} ${String(picked.length).padStart(4)} products ` +
        `(from ${pool.length} with sales data)` +
        (top ? `  · top: ${top.qtySold} sold — ${top.name.slice(0, 34)}` : '  · none yet'),
    );
  }
}

main().catch((e) => { console.error(e); process.exit(1); });
