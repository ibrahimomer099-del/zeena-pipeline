// Turns the catalogue into files that need no server at all.
//
//   node src/build-static.js
//
// Run after build-tree.js and build-category-files.js.
//
// WHY
// ---
// The app asks for `/products/cat/w-tops.json?offset=120&limit=60` and our Node
// server answers by reading the file and slicing it. That works while a server
// exists. It stops working the moment the catalogue moves to object storage,
// because storage hands back whole files — it cannot read a query string, and it
// certainly cannot slice an array.
//
// So the slicing moves here, to build time. Every page the app can ask for is
// written as its own file:
//
//   products/cat/w-tops/0.json      first 60, best sellers
//   products/cat/w-tops/60.json     next 60
//   ...
//
// The app then fetches a path instead of a query, and the whole catalogue is
// static. No compute, no server to keep alive, nothing to fall over — which is
// the entire point of the move.
//
// The ordering is preserved exactly: page 0 is the top of the ranking, and the
// last page is the worst sellers. Slicing at build time cannot reorder anything
// because it is the same array, cut.

import { readdir, readFile, writeFile, mkdir } from 'node:fs/promises';
import { join } from 'node:path';

const OUT = process.env.OUT_DIR || join(process.cwd(), 'out');

/** Must match the app's page size, or the app asks for offsets that don't exist. */
const PAGE = Number(process.env.PAGE_SIZE ?? 60);

/**
 * Writes one directory of page files for a product file.
 *
 * The pages carry `total` so the app knows the size of the whole shelf from the
 * first request, exactly as the server's slice response did.
 */
async function paginate(sourceFile, destDir, idKey, idValue) {
  const raw = JSON.parse(await readFile(sourceFile, 'utf8'));
  const products = raw.products ?? [];
  await mkdir(destDir, { recursive: true });

  const pages = Math.max(Math.ceil(products.length / PAGE), 1);
  for (let i = 0; i < pages; i += 1) {
    const offset = i * PAGE;
    const slice = products.slice(offset, offset + PAGE);
    await writeFile(
      join(destDir, `${offset}.json`),
      JSON.stringify({
        [idKey]: idValue,
        products: slice,
        count: slice.length,
        offset,
        total: products.length,
      }),
    );
  }
  return pages;
}

async function main() {
  const productsDir = join(OUT, 'products');
  const staticDir = join(OUT, 'static');
  await mkdir(staticDir, { recursive: true });

  let files = 0;

  // Leaves.
  for (const f of await readdir(productsDir)) {
    if (!f.endsWith('.json')) continue;
    const id = f.replace(/\.json$/, '');
    files += await paginate(
      join(productsDir, f),
      join(staticDir, 'products', id),
      'subcategoryId',
      id,
    );
  }

  // Merged sections.
  const catDir = join(productsDir, 'cat');
  for (const f of await readdir(catDir)) {
    if (!f.endsWith('.json')) continue;
    const id = f.replace(/\.json$/, '');
    files += await paginate(
      join(catDir, f),
      join(staticDir, 'products', 'cat', id),
      'categoryId',
      id,
    );
  }

  // The tree is already one small file the app fetches whole.
  await writeFile(
    join(staticDir, 'tree.json'),
    await readFile(join(OUT, 'tree.json'), 'utf8'),
  );

  console.log(`${files} page files written to out/static/`);
  console.log(`page size ${PAGE} — must match the app's _pageSize`);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
