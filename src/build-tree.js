// Builds tree.json from what has actually been ingested.
//
//   node src/build-tree.js
//
// The app ships with the full category tree — 289 subcategories — because that
// is the shape of the catalogue we are building toward. But showing all of it
// while only a handful are stocked means most taps land on "ما في قطع في هذا
// القسم حالياً", which reads as a broken app rather than a new one.
//
// So the served tree contains only categories that have products in them. A
// department with nothing in it disappears; a section with one stocked
// subcategory shows just that one. As ingestion fills more leaves, they appear
// on their own — no app release, no code change.
//
// Run this after every ingest.

import { readdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

const OUT = process.env.OUT_DIR || join(process.cwd(), 'out');

/**
 * Leaf ids that have at least one product, with their counts and a photo.
 *
 * The photo is the leaf's best seller — the products file is already sorted by
 * demand, so the first entry is the strongest thing in that category. Category
 * tiles used to render as painted swatches, which read as placeholder art next
 * to a grid of real photography; showing an actual product costs nothing,
 * because the image is already mirrored and served.
 */
async function stockedLeaves() {
  const counts = new Map();
  const thumbs = new Map();
  // Discounted count and deepest cut per leaf, aggregated per department below.
  // The app cannot work these out for itself: it reads one page of sixty at a
  // time and would be quoting the best discount among whatever it had scrolled
  // past, which changes as you scroll.
  const deals = new Map();
  let files = [];
  try {
    files = await readdir(join(OUT, 'products'));
  } catch {
    return { counts, thumbs, deals };
  }

  for (const f of files) {
    if (!f.endsWith('.json')) continue;
    try {
      const raw = JSON.parse(await readFile(join(OUT, 'products', f), 'utf8'));
      const products = raw.products ?? [];
      if (!products.length) continue;
      const id = f.replace(/\.json$/, '');
      counts.set(id, products.length);
      const withPhoto = products.find((p) => p.imageUrl);
      if (withPhoto) thumbs.set(id, withPhoto.imageUrl);

      let onSale = 0;
      let deepest = 0;
      for (const p of products) {
        if (!(p.wasPriceSar > p.priceSar)) continue;
        onSale += 1;
        const pct = Math.round((1 - p.priceSar / p.wasPriceSar) * 100);
        if (pct > deepest) deepest = pct;
      }
      deals.set(id, { onSale, deepest });
    } catch {
      // A half-written file from an interrupted run — skip it rather than
      // failing the whole build.
    }
  }
  return { counts, thumbs, deals };
}

/**
 * The full tree, mirrored from the app's taxonomy.
 *
 * Only ids are needed here — names and swatches come from the app's own copy,
 * which stays the source of truth for wording. This file decides *visibility*,
 * not content.
 */
async function loadAppTaxonomy() {
  // CI checks out the pipeline alone and carries its own copy of the
  // taxonomy; locally the app's file remains the source of truth.
  const dart = await readFile(
    process.env.TAXONOMY_PATH ??
      join(OUT, '..', '..', 'sundus', 'lib', 'data', 'taxonomy.dart'),
    'utf8',
  );

  const channels = [];
  let channel = null;
  let category = null;

  // Channel declarations: Channel(id: 'women', name: 'النساء', categories: _women)
  //
  // Every `\(` here is followed by `\s*`, and that is not decoration. `dart
  // format` decides for itself whether a constructor fits on one line, so a
  // formatting run — triggered by an edit anywhere else in the file — silently
  // rewrites `Category(id: …` into `Category(\n  id: …`. A regex anchored to the
  // tight form then matches nothing, this file cheerfully writes a tree with
  // zero channels, and the app falls back to its bundled taxonomy. That has
  // happened. Whitespace tolerance is what stops it happening again.
  const channelDecls = [...dart.matchAll(
    /Channel\(\s*id:\s*'([^']+)',\s*name:\s*'([^']+)',\s*nameEn:\s*'([^']*)',\s*categories:\s*(\w+),?\s*\)/g,
  )];
  const listNames = new Map(
    channelDecls.map((m) => [m[4], { id: m[1], name: m[2], nameEn: m[3] }]),
  );

  // Walk each `static const _women = <Category>[ ... ];` block in order.
  for (const [listName, meta] of listNames) {
    const start = dart.indexOf(`static const ${listName} = <Category>[`);
    if (start < 0) continue;
    const end = dart.indexOf('\n  ];', start);
    const block = dart.slice(start, end);

    channel = { ...meta, categories: [] };
    for (const catMatch of block.matchAll(
      /Category\(\s*id:\s*'([^']+)',\s*name:\s*'([^']+)',\s*nameEn:\s*'([^']*)',\s*swatch:\s*(\d+),\s*subs:\s*\[([\s\S]*?)\],?\s*\)/g,
    )) {
      category = {
        id: catMatch[1],
        name: catMatch[2],
        nameEn: catMatch[3],
        swatch: Number(catMatch[4]),
        subs: [],
      };
      for (const subMatch of catMatch[5].matchAll(
        /Subcategory\(\s*id:\s*'([^']+)',\s*name:\s*'([^']+)',\s*nameEn:\s*'([^']*)',\s*swatch:\s*(\d+),?\s*\)/g,
      )) {
        category.subs.push({
          id: subMatch[1],
          name: subMatch[2],
          nameEn: subMatch[3],
          swatch: Number(subMatch[4]),
        });
      }
      channel.categories.push(category);
    }
    channels.push(channel);
  }
  return channels;
}

async function main() {
  const { counts: stocked, thumbs, deals } = await stockedLeaves();
  const full = await loadAppTaxonomy();

  const pruned = [];
  for (const ch of full) {
    const cats = [];
    for (const cat of ch.categories) {
      // The count travels with the leaf so the app can label its filter chips
      // — "طرح وحجابات ١٠٩" — without fetching a single product. With paging
      // the app only ever holds one page, so it cannot count for itself.
      const subs = cat.subs
        .filter((s) => stocked.has(s.id))
        .map((s) => ({
          ...s,
          count: stocked.get(s.id) ?? 0,
          imageUrl: thumbs.get(s.id) ?? null,
        }));
      if (!subs.length) continue;
      // The category tile borrows from its biggest subcategory, which is the
      // most representative thing in it rather than whichever happened to sort
      // first alphabetically.
      const richest = [...subs].sort((a, b) => stocked.get(b.id) - stocked.get(a.id))[0];
      cats.push({ ...cat, imageUrl: richest.imageUrl ?? null, subs });
    }
    if (!cats.length) continue;

    // Department totals for the deal strip. Summed over the leaves that
    // survived pruning, so the figure describes exactly what a shopper can
    // reach — never a category that was hidden for being empty.
    let onSale = 0;
    let deepest = 0;
    let total = 0;
    for (const cat of cats) {
      for (const s of cat.subs) {
        total += stocked.get(s.id) ?? 0;
        const d = deals.get(s.id);
        if (!d) continue;
        onSale += d.onSale;
        if (d.deepest > deepest) deepest = d.deepest;
      }
    }
    pruned.push({ ...ch, categories: cats, count: total, onSale, maxDiscount: deepest });
  }

  const leafTotal = [...stocked.values()].reduce((a, b) => a + b, 0);

  await writeFile(
    join(OUT, 'tree.json'),
    JSON.stringify(
      { version: 1, generatedAt: new Date().toISOString(), channels: pruned },
      null,
      2,
    ),
  );

  console.log(`[tree] ${stocked.size} stocked subcategories, ${leafTotal} products`);
  for (const ch of pruned) {
    const n = ch.categories.reduce((s, c) => s + c.subs.length, 0);
    console.log(
      `  ${ch.name.padEnd(10)} ${ch.categories.length} sections, ${n} subcategories` +
        `, ${ch.onSale} on sale, up to ${ch.maxDiscount}%`,
    );
  }
  if (pruned.length === 0) {
    console.log('  (nothing stocked — the app will fall back to its bundled tree)');
  }
}

main().catch((e) => { console.error(e); process.exit(1); });
