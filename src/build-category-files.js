// Merges each section's leaves into one file, ranked by units sold.
//
//   node src/build-category-files.js
//
// Run after build-tree.js. Reads out/tree.json and out/products/<leaf>.json,
// writes out/products/cat/<categoryId>.json.
//
// WHY THIS EXISTS
// ---------------
// Tapping عبايات وكيمونو shows every leaf under it — abayas, jalabiyas,
// kaftans, hijabs. The app used to build that view by fetching each leaf and
// concatenating, which meant the order was leaf-by-leaf: 258 abayas ranked by
// sales, then 258 jalabiyas ranked by sales, and so on. Scrolling down did not
// take you from best to worst, it took you from abayas to jalabiyas.
//
// Ranking has to happen ACROSS the whole section, and it cannot happen in the
// app because the app only ever holds one page at a time. So it happens here,
// once, at build time.
//
// A product can match more than one leaf (a "shirt dress" is both), so the
// merge is deduplicated on the supplier sku — the part of the id after the
// leaf prefix — keeping whichever copy ranks highest.

import { readFile, writeFile, mkdir, readdir } from 'node:fs/promises';
import { join } from 'node:path';

const OUT = process.env.OUT_DIR || join(process.cwd(), 'out');

/** Same ordering the leaf files use, recomputed from what was written. */
const score = (p) => (p.qtySold ?? 0) * 1000 + (p.cartNudge ?? 0) * 10;

/** `w-modest-abaya-7022896001` → `7022896001`. */
const skuOf = (id) => id.slice(id.lastIndexOf('-') + 1);

async function readLeaf(leaf) {
  try {
    const raw = await readFile(join(OUT, 'products', `${leaf}.json`), 'utf8');
    return JSON.parse(raw).products ?? [];
  } catch {
    return [];
  }
}

async function main() {
  const tree = JSON.parse(await readFile(join(OUT, 'tree.json'), 'utf8'));
  const dir = join(OUT, 'products', 'cat');
  await mkdir(dir, { recursive: true });

  let written = 0;
  let biggest = { id: '', n: 0 };

  for (const channel of tree.channels) {
    for (const category of channel.categories) {
      const subs = category.subs ?? [];
      // A section with one leaf would be a byte-for-byte copy of that leaf.
      // The app asks for the leaf directly in that case.
      if (subs.length < 2) {
        category.count = subs[0]?.count ?? 0;
        continue;
      }

      const bySku = new Map();
      for (const sub of subs) {
        for (const p of await readLeaf(sub.id)) {
          const sku = skuOf(p.id);
          const seen = bySku.get(sku);
          if (!seen || score(p) > score(seen)) bySku.set(sku, p);
        }
      }

      const products = [...bySku.values()].sort((a, b) => score(b) - score(a));
      await writeFile(
        join(dir, `${category.id}.json`),
        JSON.stringify(
          { categoryId: category.id, count: products.length, products },
          null,
          2,
        ),
      );

      // The section's own total, which is NOT the sum of its leaves: a product
      // matching two leaves is one thing to buy. Without this the app's header
      // promised 883 abayas, stopped at 849, and said "you have reached the end"
      // under a number it had just contradicted.
      category.count = products.length;

      written += 1;
      if (products.length > biggest.n) biggest = { id: category.id, n: products.length };
      console.log(
        `  ${category.id.padEnd(20)} ${String(products.length).padStart(5)} products ` +
          `from ${subs.length} leaves   top seller ${products[0]?.qtySold ?? 0} sold`,
      );
    }
  }

  // The tree carries the section totals back to the app, which cannot count
  // them itself now that it reads one page at a time.
  await writeFile(join(OUT, 'tree.json'), JSON.stringify(tree, null, 2));

  const files = await readdir(dir);
  console.log(
    `\n${written} section files written (${files.length} on disk). ` +
      `Biggest: ${biggest.id} at ${biggest.n}. tree.json updated with section totals.`,
  );
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
