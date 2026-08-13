// Mirrors product photos onto our own storage.
//
// We copy rather than hotlink for three reasons, in order of how badly each one
// bites: the source blocks hotlinking and the catalogue silently goes blank;
// their URLs rotate; and their CDN is slow into Sudan.
//
// Resizing is the part that matters most for this market. A source photo is
// often 500KB+. On expensive Sudanese mobile data a grid of those is the
// difference between an app that feels fast and one people uninstall. We store
// one 600px WebP per image, which lands around 40KB.

import { createHash } from 'node:crypto';
import { mkdir, writeFile, access } from 'node:fs/promises';
import { dirname, join } from 'node:path';

let sharp = null;
try {
  ({ default: sharp } = await import('sharp'));
} catch {
  // Without sharp we still mirror, just unresized. Better a working catalogue
  // with heavy images than no catalogue.
  console.warn('[images] sharp not installed — storing originals unresized');
}

const WIDTH = 600;
const QUALITY = 78;

const exists = (p) => access(p).then(() => true, () => false);

/** Stable filename from the source URL, so re-runs never re-download. */
export function imageKey(url) {
  return createHash('sha1').update(url).digest('hex').slice(0, 16) + '.webp';
}

/**
 * Downloads, resizes and stores one image.
 * Returns the app-facing path, or null if it couldn't be fetched.
 */
export async function mirrorImage(url, outDir, publicBase = '/img') {
  if (!url) return null;

  const key = imageKey(url);
  const dest = join(outDir, key);

  // Already have it — an interrupted run resumes for free.
  if (await exists(dest)) return `${publicBase}/${key}`;

  // Retried, because giving up after one attempt silently costs products.
  // A run at concurrency 10 left 31 items with no photo; every one of those
  // URLs answered HTTP 200 when asked again, so the failures were the CDN
  // shedding load, not dead links. A product with no photo is unsellable.
  let buf = null;
  for (let attempt = 0; attempt < 3 && !buf; attempt++) {
    if (attempt) await new Promise((r) => setTimeout(r, 400 * attempt));
    try {
      // Referer must match the image's own host. A hardcoded one from another
      // source reads as hotlinking and gets refused.
      const res = await fetch(url, {
        signal: AbortSignal.timeout(45000),
        headers: { Referer: new URL(url).origin + '/', 'User-Agent': 'Mozilla/5.0' },
      });
      if (res.ok) buf = Buffer.from(await res.arrayBuffer());
      else if (res.status === 404 || res.status === 403) return null; // genuinely gone
    } catch {
      // Timeout or socket error — worth another go.
    }
  }
  if (!buf) return null;

  await mkdir(dirname(dest), { recursive: true });

  if (sharp) {
    try {
      buf = await sharp(buf).resize({ width: WIDTH, withoutEnlargement: true })
        .webp({ quality: QUALITY })
        .toBuffer();
    } catch {
      // Corrupt or unsupported source image — keep the original bytes.
    }
  }

  await writeFile(dest, buf);
  return `${publicBase}/${key}`;
}

/** Mirrors a gallery, dropping any that fail. */
export async function mirrorAll(urls, outDir, publicBase) {
  const out = [];
  for (const u of urls ?? []) {
    const stored = await mirrorImage(u, outDir, publicBase);
    if (stored) out.push(stored);
  }
  return out;
}
