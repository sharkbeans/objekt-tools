// Takes objekt.top's market apart into originals and reprints (RS). Its
// numbers are per collection, and a reprint is in the original's collection,
// so its floor, listing count and history mix the two. Which copy is which is
// known by token id; see reprint-decisions.server.ts. No I/O here.

import type { MarketEntry, SellerCheck } from "@/lib/inventory-market-api";
import type { PricingCollection } from "@/lib/inventory-pricing";
import { editionKey } from "@/lib/reprint";

/** The UTC day reprints came out (28 December, midnight in Korea). */
export const REPRINT_DAY = "2026-12-27";

/** An objekt on someone's sale list, as market-sellers.ts reads them. */
export type SellerListing = {
  slug: string;
  collectionId: string;
  /** Its token id, or something unique when there's none. */
  objekt: string;
  seller: string;
  price: number | null;
  currency: string | null;
};

/** One edition's part of a collection's market. */
export type EditionMarket = {
  /** Copies on sale, including ones with no price. */
  count: number;
  /** The lowest ask, in USD. */
  minPrice: number | null;
  sellers: number;
  /** The seller, when only one names a price. */
  sole: string | null;
};
export type Editions = { original: EditionMarket; reprint: EditionMarket };

function editionMarket(
  listings: readonly SellerListing[],
  usdPerUnit: Readonly<Record<string, number>>,
): EditionMarket {
  const objekts = new Set<string>();
  const sellers = new Set<string>();
  let minPrice: number | null = null;
  for (const { objekt, seller, price, currency } of listings) {
    objekts.add(objekt);
    if (price === null) continue;
    sellers.add(seller);
    const rate = currency === "USD" ? 1 : usdPerUnit[currency ?? ""];
    if (rate)
      minPrice = Math.min(minPrice ?? Number.POSITIVE_INFINITY, price * rate);
  }
  const [first] = sellers;
  return {
    count: objekts.size,
    minPrice,
    sellers: sellers.size,
    sole: sellers.size === 1 ? first || null : null,
  };
}

/** The market of each reprinted collection, by slug, from who lists what. */
export function editionMarkets(
  listings: readonly SellerListing[],
  /** collectionIds with reprints. */
  reprinted: { has(collectionId: string): boolean },
  /** Token ids of reprints. */
  reprints: ReadonlySet<string>,
  usdPerUnit: Readonly<Record<string, number>>,
): Map<string, Editions> {
  const bySlug = new Map<
    string,
    { original: SellerListing[]; reprint: SellerListing[] }
  >();
  for (const listing of listings) {
    if (!reprinted.has(listing.collectionId)) continue;
    let lists = bySlug.get(listing.slug);
    if (!lists) {
      lists = { original: [], reprint: [] };
      bySlug.set(listing.slug, lists);
    }
    lists[reprints.has(listing.objekt) ? "reprint" : "original"].push(listing);
  }
  return new Map(
    [...bySlug].map(([slug, { original, reprint }]) => [
      slug,
      {
        original: editionMarket(original, usdPerUnit),
        reprint: editionMarket(reprint, usdPerUnit),
      },
    ]),
  );
}

export type SplitMarket<C extends PricingCollection> = {
  collections: C[];
  market: Map<string, MarketEntry>;
  copies: Map<string, number>;
  sellers: Map<string, SellerCheck>;
};

/**
 * The whole market with a reprinted collection as two: its slug for the
 * originals, and editionKey(slug, true) for the reprints. Everything else is
 * left as it was.
 */
export function splitMarket<C extends PricingCollection>(
  whole: {
    collections: readonly C[];
    market: ReadonlyMap<string, MarketEntry>;
    copies: ReadonlyMap<string, number>;
    sellers: ReadonlyMap<string, SellerCheck>;
  },
  /** Reprints minted, by collectionId. */
  reprinted: ReadonlyMap<string, { total: number }>,
  editions: ReadonlyMap<string, Editions>,
): SplitMarket<C> {
  const collections = [...whole.collections];
  const market = new Map(whole.market);
  const copies = new Map(whole.copies);
  const sellers = new Map(whole.sellers);
  for (const c of whole.collections) {
    const reprints = reprinted.get(c.collectionId ?? "")?.total ?? 0;
    if (reprints === 0) continue;
    const key = editionKey(c.slug, true);
    collections.push({ ...c, slug: key, reprint: true });
    copies.set(key, reprints);
    const minted = whole.copies.get(c.slug);
    if (minted) copies.set(c.slug, Math.max(1, minted - reprints));

    const entry = whole.market.get(c.slug);
    const split = editions.get(c.slug);
    // Not on sale now, or nobody has read who lists which copies yet.
    if (!entry || !split) continue;
    // With a listing missing there's no telling whose it is.
    const known = sellers.has(c.slug);
    for (const [slug, part] of [
      [c.slug, split.original],
      [key, split.reprint],
    ] as const) {
      sellers.delete(slug);
      if (part.count === 0) {
        market.delete(slug);
        continue;
      }
      market.set(slug, {
        ...entry,
        slug,
        count: part.count,
        minPrice: part.minPrice,
      });
      if (known) sellers.set(slug, { sellers: part.sellers, sole: part.sole });
    }
  }
  return { collections, market, copies, sellers };
}

type HistoryPoint = {
  date: string;
  floorUsd: number;
  medianUsd: number;
  listingCount: number;
};

/**
 * What's known of one edition's price history. From REPRINT_DAY a recorded
 * floor is whichever edition was cheaper, so it's no use to either: originals
 * keep the days before it, and both get today's own floor.
 */
export function editionHistory(
  points: readonly HistoryPoint[],
  reprint: boolean,
  entry: Pick<MarketEntry, "count" | "minPrice"> | undefined,
  today: string,
): HistoryPoint[] {
  const own = reprint ? [] : points.filter((p) => p.date < REPRINT_DAY);
  if (!entry?.minPrice) return own;
  return [
    ...own,
    {
      date: today,
      floorUsd: entry.minPrice,
      medianUsd: entry.minPrice,
      listingCount: entry.count,
    },
  ];
}

type PricedListing = {
  usdPrice: number | null;
  isQyop: boolean;
  seller: string | null;
};

/** objekt.top's stats for a collection, for some of its listings only. */
export function listingStats(listings: readonly PricedListing[]) {
  const prices = listings
    .flatMap((l) => (l.isQyop || l.usdPrice === null ? [] : [l.usdPrice]))
    .sort((a, b) => a - b);
  const mid = prices.length >> 1;
  return {
    total: listings.length,
    floorPrice: prices[0] ?? null,
    medianPrice:
      prices.length === 0
        ? null
        : prices.length % 2
          ? prices[mid]
          : (prices[mid - 1] + prices[mid]) / 2,
    maxPrice: prices.at(-1) ?? null,
    sellers: new Set(listings.map((l) => l.seller)).size,
  };
}
