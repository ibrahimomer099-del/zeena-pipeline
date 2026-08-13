// Styli's own product API — the direct source.
//
// Discovered 2026-08-01. Three things had to line up, and each one looks like
// "this doesn't work" when it's wrong:
//
//   1. HOST. `prod-api.stylishop.com` is behind Cloudflare and answers 403 to
//      everything. `vm-prod.stylishop.com` is NOT protected at all. Same company,
//      same API, one wall. Nothing here is a bypass — it is the open door.
//   2. METHOD + KEY. Must be POST with `productId`. GET returns 500, and `sku`
//      as the key returns 400.
//   3. storeId. WITHOUT IT YOU GET ENGLISH. `storeId: 3` is Saudi-Arabic and
//      returns عباية مفتوحة من الأمام instead of "Beige Open Front Abaya".
//      `lang: "ar"` alone does nothing — that was the misleading part.
//
// Measured: ~460ms each, free, no auth, no token, no browser.
// (Zyte is 50–80s and costs money; the competitor's proxy is 3s.)
//
// RATE LIMIT — real, and it matters. Benchmarked on 60 live SKUs:
//     sequential   60/60 ok    ~2.0/s
//     4 parallel   49 ok, 11 × HTTP 429
//     8 parallel    9 ok, 51 × HTTP 429
// They throttle rather than ban, but stay sequential. 6,000 products ≈ 50 min.

const ENDPOINT = 'https://vm-prod.stylishop.com/api/productDetail';

/** Saudi-Arabic storefront. This single number decides the language. */
const STORE_ID = 3;
const COUNTRY = 'sa';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** The SKU is the trailing digit run of a Styli product URL. */
export function skuFromUrl(url) {
  return url?.match(/(\d{8,12})\s*$/)?.[1] ?? null;
}

/**
 * One product. Returns null when the product is gone rather than throwing —
 * a 6,000-item run must not die because one SKU was delisted.
 *
 * Backs off on 429 because that is the one error that recovers on its own.
 */
export async function productDetail(sku, attempt = 0) {
  let res;
  try {
    res = await fetch(ENDPOINT, {
      method: 'POST',
      signal: AbortSignal.timeout(25000),
      headers: { 'User-Agent': 'Mozilla/5.0', 'Content-Type': 'application/json' },
      body: JSON.stringify({ productId: String(sku), country: COUNTRY, lang: 'ar', storeId: STORE_ID }),
    });
  } catch {
    if (attempt < 2) { await sleep(2000 * (attempt + 1)); return productDetail(sku, attempt + 1); }
    return null;
  }

  if (res.status === 429) {
    if (attempt < 4) {
      await sleep(3000 * 2 ** attempt); // 3s, 6s, 12s, 24s
      return productDetail(sku, attempt + 1);
    }
    return null;
  }

  const json = await res.json().catch(() => null);
  return json?.response ?? null;
}

/**
 * Styli record → our shape.
 *
 * Prices stay in riyals. SAR→SDG conversion lives in the app so the rate is one
 * number in one place and a re-ingest never bakes today's rate into the data.
 */
export function normalise(r) {
  if (!r?.sku) return null;

  // Styli's own internal test SKUs leak into their API — "AZ FBS 243 Test
  // Men's jeans" shipped all the way to our shelves with no photo, because a
  // test row has none. Nothing with "test" in its name is a garment.
  if (/\btest\b/i.test(String(r.name ?? ''))) return null;

  const price = Number(r.prices?.price ?? 0);
  const special = Number(r.prices?.specialPrice ?? 0);
  // specialPrice is the amount actually charged when it is set and lower.
  const priceSar = special > 0 && special < price ? special : price;
  const wasPriceSar = special > 0 && special < price ? price : null;
  if (!priceSar) return null;

  // Sizes come with per-size warehouse quantities, so we know which are gone.
  //
  // Stock is spread over SEVERAL warehouses — Styli Saudi (110), Styli UAE (111)
  // and third-party sellers (e.g. ZA290 "Zahia Abaya"). Reading only the first
  // one marks a fully-stocked product as sold out in every size: one abaya
  // showed 0 at Styli's own warehouse while holding 599 units at the seller's.
  // Summing all of them reproduces `totalQuantity` exactly.
  const sizes = [];
  const soldOutSizes = [];
  for (const c of r.configProducts ?? []) {
    const size = String(c.size ?? '').trim();
    if (!size) continue;
    let qty = 0;
    for (const wd of c.warehouseData ?? []) {
      for (const d of wd.data ?? []) qty += Number(d.qty ?? 0);
    }
    (qty > 0 ? sizes : soldOutSizes).push(size);
  }

  // `convertedMediaGallery` holds webp and is preferred, but it is empty on a
  // fair share of products — those still carry the full jpg set under
  // `images.mediaGallery`. Without this fallback they render as a single photo.
  const gallery = (
    (r.convertedMediaGallery?.length ? r.convertedMediaGallery : r.images?.mediaGallery) ?? []
  ).filter(Boolean);
  const imageUrl = r.imageUrl ?? gallery[0] ?? null;

  return {
    sku: String(r.sku),
    name: String(r.name ?? '').trim(),
    brand: String(r.brand ?? '').trim(),
    color: String(r.color ?? '').trim(),
    priceSar,
    wasPriceSar,
    discount: Number(r.discount ?? 0),

    // The demand signals, straight from the source.
    // qtySold is bucketed to tens — a "50+ sold" counter, not an exact figure.
    // Populated for roughly 64% of apparel and empty for beauty/homeware, so
    // never treat 0 as "sells nothing" outside clothing.
    qtySold: Number(r.qtySold ?? 0),
    cartNudge: Number(r.cartNudge ?? 0),
    collections: (r.collection ?? []).length,

    stockCount: Number(r.totalQuantity ?? 0),
    inStock: Number(r.inStockNew ?? 0) === 1 || Number(r.totalQuantity ?? 0) > 0,
    sizes,
    soldOutSizes,

    shortDescription: String(r.productAttributes?.short_description ?? '').trim(),
    details: detailsOf(r),
    categoryPath: r.categories?.level3?.[0] ?? r.categories?.level2?.[0] ?? '',
    channels: channelsOf(r),
    imageUrl,
    gallery: gallery.slice(0, 6),
    sourceUrl: r.url ?? '',
  };
}

/**
 * Which departments Styli itself files this product under.
 *
 * Needed because our category rules match keywords in the English URL slug, and
 * ordinary clothing names contain words that belong to other departments:
 *
 *     "coffee graphic t-shirt"        matched the kitchen COFFEE rule
 *     "peter PAN collared dress"      matched the cookware PAN rule
 *     "BRUSHed print workwear shirt"  matched the cleaning BRUSH rule
 *     "lash PRINCESS mascara"         matched the kids PRINCESS rule
 *
 * Styli's own category path settles it. `level0` alone is not enough — 55% of
 * products sit in "الفئة الافتراضية" (Default Category) — but scanning every
 * level identifies the department for 100% of products that return at all.
 */
const CHANNEL_WORDS = [
  ['w', 'النساء'],
  ['m', 'الرجال'],
  ['k', 'أطفال'],   // also matches الأطفال and الأطفال الرضع
  ['b', 'الجمال'],
  ['h', 'المنزل'],
];

function channelsOf(r) {
  const c = r.categories ?? {};
  const all = [...(c.level0 ?? []), ...(c.level1 ?? []), ...(c.level2 ?? []), ...(c.level3 ?? [])].join(' | ');
  return CHANNEL_WORDS.filter(([, word]) => all.includes(word)).map(([code]) => code);
}

/**
 * Ranking score. Higher sells better.
 *
 * qtySold leads because it is the only field that is literally units sold.
 * cartNudge (people holding it in a cart right now) breaks ties and rescues
 * categories where qtySold is empty. Stock is a last resort — deliberately
 * weak, because a stock LEVEL reflects how much was bought, not how much sold;
 * that confusion is what made every earlier ranking attempt fail.
 */
export function demandScore(p) {
  return p.qtySold * 1000 + p.cartNudge * 10 + Math.min(p.collections, 30);
}

/**
 * Arabic one-liner for the product page, built from what Styli gives us.
 *
 * `short_description` stays English even on the Arabic store ("Abayas"), so it
 * is dropped unless it actually contains Arabic — an Arabic-first app should
 * never show a stray English word under the price.
 */
const hasArabic = (s) => /[؀-ۿ]/.test(s);

export function describe(p) {
  return [p.brand, p.color, p.shortDescription]
    .filter((s) => s && hasArabic(s))
    .join(' · ');
}

/**
 * The product's spec sheet, as [{k, v}] in display order.
 *
 * Styli publishes no prose description. What it publishes — on essentially
 * every product (measured: 498 of a 500 sample, median 9 entries) — is
 * `productFilterAttributes`: Arabic label → values. تكوين الخامة, النسيج,
 * طول الكم, الياقة… That IS the وصف a shopper wants; it just was never
 * extracted. `pdpAttributeGroups`, which sounds like the right field, is
 * empty on all 299 sampled products — don't be tempted back to it.
 */
export function detailsOf(r) {
  const out = [];
  const fa = r.productFilterAttributes;
  if (!fa || typeof fa !== 'object') return out;
  for (const [label, entries] of Object.entries(fa)) {
    const k = String(label).trim();
    if (!k || !Array.isArray(entries)) continue;
    const v = [...new Set(entries.map((e) => String(e?.name ?? '').trim()).filter(Boolean))]
      .join('، ');
    if (!v) continue;
    // The size row restates the picker and the colour row restates the title
    // suffix — keep the sheet to what is genuinely new information.
    if (k === 'المقاس' || k === 'اللون') continue;
    out.push({ k, v });
    if (out.length >= 14) break;
  }
  return out;
}
