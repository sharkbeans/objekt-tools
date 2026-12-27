// Prices a wallet against objekt.top's public market API. How a price is
// worked out is in inventory-pricing.ts; the reasoning, in
// docs/inventory-value.md.
//
// objekt.top's market is the asking prices in users' "Discoverable" Sale
// lists. There are no sale prices anywhere: payment happens off-chain.

import { describeError } from "@/lib/indexer-fallback";
import {
  getJson,
  getListings,
  type MarketEntry,
  type SellerCheck,
} from "@/lib/inventory-market-api";
import {
  fairPrice,
  guessPastSellers,
  guessSellers,
  marketMove,
  marketPrices,
  type PricingCollection,
  pastMove,
  pastPrice,
  RARE_COPIES,
  trustFor,
} from "@/lib/inventory-pricing";
import {
  getMarketSellers,
  marketEditions,
  sellersReadAt,
} from "@/lib/market-sellers.server";
import { getOwnedObjektChunk } from "@/lib/owned-objekt-list";
import {
  OWNED_COPY_SERIAL_ESTIMATED,
  OWNED_COPY_TRANSFERABLE,
  type OwnedCollectionInfo,
} from "@/lib/owned-objekt-params";
import { editionKey, fromEditionKey, isReprint } from "@/lib/reprint";
import {
  findReprints,
  getOwnedReprints,
  getReprintCopies,
  type ReprintCopies,
} from "@/lib/reprint-decisions.server";
import {
  editionHistory,
  listingStats,
  splitMarket,
} from "@/lib/reprint-market";

const SNAPSHOT_TTL_MS = 30 * 60 * 1000;

/** Sellers naming a price for each tier; see ValueTier. */
const SOLID_SELLERS = 5;
const THIN_SELLERS = 3;

// Sellers come from reading the market's sale lists every few hours (see
// market-sellers.ts). A collection that isn't in there, most likely listed
// since, is looked up at a request each, so only where sellers change a price
// most: asks well above what's expected, biggest difference first.
const CHECK_ABOVE = 1.1;
/** Not worth a request under this much of a wallet's value. */
const CHECK_MIN_STAKE_USD = 0.5;
/** Requests one valuation may spend on it. */
const CHECK_BUDGET = 50;
const CHECK_CONCURRENCY = 6;
/** An unchecked ask this far above what's expected is taken as one seller's. */
const UNCHECKED_DOUBT = 2;
/** A check outlives the market snapshot while its /market entry is the same. */
const CHECK_TTL_MS = 12 * 60 * 60 * 1000;
const CHECK_CACHE_MAX = 10_000;

/** Drops a cache's oldest entries, so it can't grow for as long as we're up. */
function trim(cache: Map<string, unknown>, max: number) {
  for (const oldest of cache.keys()) {
    if (cache.size <= max) break;
    cache.delete(oldest);
  }
}

// Everything by slug here is by editionKey: a reprinted collection's slug is
// its originals, and its reprints go by a key of their own.
type Snapshot = {
  fetchedAt: number;
  market: Map<string, MarketEntry>;
  slugByCollectionId: Map<string, string>;
  collectionIdBySlug: Map<string, string>;
  /** Reprints (RS), whose prices move apart from the originals'. */
  reprintSlugs: ReadonlySet<string>;
  /** How many reprints there are, by collectionId. */
  reprintCopies: ReadonlyMap<string, ReprintCopies>;
  copiesBySlug: Map<string, number>;
  /** Who names a price, for the collections that's known of. */
  sellersBySlug: ReadonlyMap<string, SellerCheck>;
  /** When those were read; see sellersReadAt. */
  sellersAt: number;
  /** What each collection should ask, judging by the others. */
  expectedBySlug: Map<string, number>;
  /** What common ones sell for at the least; see flatPrices. */
  flatBySlug: Map<string, number>;
};

type CollectionMeta = PricingCollection & { collectionId: string };

let snapshot: Snapshot | null = null;
let inflight: Promise<Snapshot> | null = null;

/** One shared snapshot of /market, /collections and /collections/rarity. */
async function getSnapshot(): Promise<Snapshot> {
  if (
    snapshot &&
    Date.now() - snapshot.fetchedAt < SNAPSHOT_TTL_MS &&
    snapshot.sellersAt === sellersReadAt()
  ) {
    return snapshot;
  }
  inflight ??= (async () => {
    try {
      const [market, all, rarity, reprintCopies] = await Promise.all([
        getJson<MarketEntry[]>("/market"),
        getJson<{ collections: CollectionMeta[] }>(
          "/collections?originals=false&ids=false",
        ),
        getJson<{ slug: string; count: number }[]>("/collections/rarity"),
        getReprintCopies().catch((error) => {
          console.warn("Counting reprints failed:", describeError(error));
          return snapshot?.reprintCopies ?? new Map<string, ReprintCopies>();
        }),
      ]);
      const allSellers = await getMarketSellers(market);
      const sellersAt = sellersReadAt();
      const split = splitMarket(
        {
          collections: all.collections,
          market: new Map(market.map((entry) => [entry.slug, entry])),
          copies: new Map(rarity.map((r) => [r.slug, r.count])),
          sellers: allSellers,
        },
        reprintCopies,
        marketEditions(),
      );
      const { collections, copies: copiesBySlug } = split;
      const sellersBySlug = split.sellers;
      // Rare drops have few other asks to judge by, so the fit needs to know
      // when several are the same person's.
      const soleSellers = new Map<string, string>();
      for (const [slug, { sole }] of sellersBySlug) {
        if (sole && (copiesBySlug.get(slug) ?? RARE_COPIES) < RARE_COPIES) {
          soleSellers.set(slug, sole);
        }
      }
      const floors = new Map(
        [...split.market.values()].flatMap((entry) =>
          entry.minPrice === null ? [] : [[entry.slug, entry.minPrice]],
        ),
      );
      const prices = marketPrices(collections, floors, copiesBySlug, {
        sellers: new Map(
          [...sellersBySlug].map(([slug, { sellers }]) => [slug, sellers]),
        ),
        soleSellers,
      });
      snapshot = {
        fetchedAt: Date.now(),
        market: split.market,
        slugByCollectionId: new Map(
          all.collections.map((c) => [c.collectionId, c.slug]),
        ),
        collectionIdBySlug: new Map(
          all.collections.map((c) => [c.slug, c.collectionId]),
        ),
        reprintSlugs: new Set(collections.filter(isReprint).map((c) => c.slug)),
        reprintCopies,
        copiesBySlug,
        sellersBySlug,
        sellersAt,
        expectedBySlug: prices.expected,
        flatBySlug: prices.flat,
      };
      return snapshot;
    } finally {
      inflight = null;
    }
  })();
  return inflight;
}

/**
 * How many sellers name a price, so how sure the price is. The last two have
 * no ask, so their price is what similar objekts ask.
 */
export type ValueTier =
  | "liquid" // 5+ sellers: the lowest ask as it is
  | "thin" // 3-4 sellers: mostly the lowest ask
  | "few" // 1-2 sellers: mostly what similar objekts ask
  | "unchecked" // has an ask, but its sellers weren't looked up
  | "unpriced" // listed, but only QYOP / no price
  | "unlisted"; // nobody is selling it

export type ValuedCollection = OwnedCollectionInfo & {
  slug: string | null;
  /**
   * These copies are reprints (RS). A wallet with both has the collection
   * twice, so tell them apart with editionKey.
   */
  reprint: boolean;
  /** Transferable copies only: the rest can't be sold, so aren't valued. */
  owned: number;
  serials: { serial: number; estimated: boolean }[];
  copiesInExistence: number | null;
  listings: number;
  /** Sellers naming a price; a guess from `listings` unless checked. */
  sellers: number;
  sellersChecked: boolean;
  floorUsd: number | null;
  hasQyop: boolean;
  tier: ValueTier;
  /** What similar objekts ask; null when there are too few of them. */
  expectedUsd: number | null;
  /** 0-1: how much of the price is its own lowest ask, the rest expected. */
  trust: number;
  /** What a copy is counted at. Null when there's nothing to go by. */
  priceUsd: number | null;
  /** Nobody asks a price, so it's all what similar objekts ask. */
  estimated: boolean;
  /** True when the price is well under the lowest ask. */
  adjusted: boolean;
  /** Counted in the total: it has a price. */
  counted: boolean;
  /** price × owned copies when counted, otherwise null. */
  valueUsd: number | null;
  /** Raw floor × owned copies; null when there is no floor. */
  naiveValueUsd: number | null;
};

export type InventoryValueResponse = {
  nickname: string;
  address: string;
  /** When this wallet was walked and priced; older on a cache hit. */
  valuedAt: string;
  marketFetchedAt: string;
  totals: {
    /** Transferable objekts, the only ones valued. */
    objekts: number;
    /** Non-transferable objekts left out entirely. */
    excludedUntransferable: number;
    collections: number;
    /** The headline: every objekt with a price. */
    valueUsd: number;
    /** The part of it nobody asks a price for; see `estimated`. */
    estimatedUsd: number;
    /** Every floor × copies, as asked (for comparison). */
    naiveValueUsd: number;
    byTier: Record<ValueTier, { collections: number; valueUsd: number }>;
  };
  collections: ValuedCollection[];
};

function tierFor(
  entry: MarketEntry | undefined,
  { sellers, checked }: SellerCount,
): ValueTier {
  if (!entry || entry.count === 0) return "unlisted";
  if (entry.minPrice === null) return "unpriced";
  if (!checked) return "unchecked";
  if (sellers >= SOLID_SELLERS) return "liquid";
  if (sellers >= THIN_SELLERS) return "thin";
  return "few";
}

/** Whether a collection has both originals and reprints; either's key. */
const isSplit = (snap: Snapshot, key: string) =>
  snap.reprintSlugs.has(editionKey(fromEditionKey(key).id, true));

type SellerCount = { sellers: number; checked: boolean };
const sellerChecks = new Map<
  string,
  { at: number; fingerprint: string; promise: Promise<SellerCheck> }
>();

/** Changes whenever a collection's listings likely did. */
const fingerprint = (entry: MarketEntry) =>
  // Two digits: an ask in won drifts a little in dollars every day.
  `${entry.count}|${entry.listedAt}|${entry.minPrice?.toPrecision(2)}`;

function cachedSellers(entry: MarketEntry): Promise<SellerCheck> | null {
  const hit = sellerChecks.get(entry.slug);
  return hit &&
    Date.now() - hit.at < CHECK_TTL_MS &&
    hit.fingerprint === fingerprint(entry)
    ? hit.promise
    : null;
}

/** Who names a price for a collection, or for one edition. One request. */
function checkSellers(
  entry: MarketEntry,
  isSplit: boolean,
): Promise<SellerCheck> {
  const cached = cachedSellers(entry);
  if (cached) return cached;
  const check = {
    at: Date.now(),
    fingerprint: fingerprint(entry),
    promise: (async () => {
      // Priced listings sort first, so 100 is plenty to count 5 sellers.
      const { id: slug, reprint } = fromEditionKey(entry.slug);
      const all = await getListings(slug);
      const reprints = await findReprints(
        isSplit ? all.flatMap((l) => l.objekt ?? []) : [],
      );
      const listings = isSplit
        ? all.filter((l) => reprints.has(l.objekt ?? "") === reprint)
        : all;
      const ids = new Set(
        listings.filter((l) => l.priced).map((l) => l.seller),
      );
      const [first] = ids;
      return { sellers: ids.size, sole: ids.size === 1 ? first || null : null };
    })(),
  };
  sellerChecks.delete(entry.slug);
  sellerChecks.set(entry.slug, check);
  trim(sellerChecks, CHECK_CACHE_MAX);
  // A failed check isn't cached: the next valuation tries again.
  check.promise.catch(() => {
    if (sellerChecks.get(entry.slug) === check) {
      sellerChecks.delete(entry.slug);
    }
  });
  return check.promise;
}

/**
 * How many sellers name a price for each collection, from the market's sale
 * lists. For any not in there, it's checked where that changes the wallet's
 * value most, within `budget` requests, and otherwise guessed from the
 * listing count. A far-off ask that isn't checked is taken as one seller's,
 * so a bad price can't get through that way.
 */
async function countSellers(
  snap: Snapshot,
  items: readonly { slug: string; owned: number }[],
  budget = CHECK_BUDGET,
): Promise<Map<string, SellerCount>> {
  const result = new Map<string, SellerCount>();
  const wanted: { entry: MarketEntry; stake: number }[] = [];
  const known: Promise<void>[] = [];
  for (const { slug, owned } of items) {
    const entry = snap.market.get(slug);
    if (!entry || entry.minPrice === null) {
      result.set(slug, { sellers: 0, checked: false });
      continue;
    }
    const scanned = snap.sellersBySlug.get(slug);
    if (scanned && scanned.sellers > 0) {
      result.set(slug, { sellers: scanned.sellers, checked: true });
      continue;
    }
    const floor = entry.minPrice;
    const expected = snap.expectedBySlug.get(slug);
    const doubtful = floor > (expected ?? 0) * UNCHECKED_DOUBT;
    result.set(slug, {
      sellers: doubtful ? 1 : guessSellers(entry.count),
      checked: false,
    });
    const cached = cachedSellers(entry);
    if (cached) {
      known.push(
        cached.then(
          ({ sellers }) => {
            result.set(slug, { sellers, checked: true });
          },
          () => {},
        ),
      );
      continue;
    }
    // At or under the expected price, the lowest ask stands whoever asks it.
    if (expected !== undefined && floor <= expected * CHECK_ABOVE) continue;
    const copies = snap.copiesBySlug.get(slug);
    const low = fairPrice({ floor, sellers: 1, copies, expected }) ?? 0;
    const stake = (floor - low) * owned;
    if (stake >= CHECK_MIN_STAKE_USD) wanted.push({ entry, stake });
  }
  const queue = wanted.sort((a, b) => b.stake - a.stake).slice(0, budget);
  let next = 0;
  await Promise.all([
    ...known,
    ...Array.from({ length: Math.min(CHECK_CONCURRENCY, queue.length) }, () =>
      (async () => {
        while (next < queue.length) {
          const { entry } = queue[next++];
          try {
            const { sellers } = await checkSellers(
              entry,
              isSplit(snap, entry.slug),
            );
            result.set(entry.slug, { sellers, checked: true });
          } catch {
            // Keep the guess.
          }
        }
      })(),
    ),
  ]);
  return result;
}

/**
 * A collection's price per copy today. With no ask, it's the flat price if
 * it's common, else what similar ones ask. Null when there's no telling.
 */
function priceNow(
  snap: Snapshot,
  slug: string,
  sellers: number,
): number | null {
  const floor = snap.market.get(slug)?.minPrice ?? null;
  if (floor === null) {
    return snap.flatBySlug.get(slug) ?? snap.expectedBySlug.get(slug) ?? null;
  }
  return fairPrice({
    floor,
    sellers,
    copies: snap.copiesBySlug.get(slug),
    expected: snap.expectedBySlug.get(slug),
  });
}

/**
 * Valued wallets by address, so a refresh doesn't walk the wallet again
 * (78k objekts take ~5s). In memory like the market snapshot.
 */
const WALLET_TTL_MS = 10 * 60 * 1000;
/** Big wallets are several MB each, so keep only the latest few. */
const WALLET_CACHE_MAX = 20;
const walletCache = new Map<
  string,
  {
    valuedAt: number;
    /** The sellers it was valued with: newer ones make it out of date. */
    sellersAt: number;
    promise: Promise<InventoryValueResponse>;
  }
>();

/**
 * A wallet priced against objekt.top, cached for WALLET_TTL_MS. `fresh`
 * skips the cache (the page's Refresh). Concurrent calls share one run.
 */
export async function valueWallet(
  nickname: string,
  address: string,
  { fresh = false }: { fresh?: boolean } = {},
): Promise<InventoryValueResponse> {
  const key = address.toLowerCase();
  const hit = walletCache.get(key);
  if (
    !fresh &&
    hit &&
    Date.now() - hit.valuedAt < WALLET_TTL_MS &&
    hit.sellersAt === sellersReadAt()
  ) {
    // Re-insert so the Map's order stays least recently used first.
    walletCache.delete(key);
    walletCache.set(key, hit);
    return { ...(await hit.promise), nickname };
  }
  const entry = {
    valuedAt: Date.now(),
    sellersAt: sellersReadAt(),
    promise: computeWallet(nickname, address),
  };
  walletCache.delete(key);
  walletCache.set(key, entry);
  trim(walletCache, WALLET_CACHE_MAX);
  // A failed run isn't cached: the next request tries again.
  entry.promise.catch(() => {
    if (walletCache.get(key) === entry) walletCache.delete(key);
  });
  return entry.promise;
}

async function computeWallet(
  nickname: string,
  address: string,
): Promise<InventoryValueResponse> {
  const snapshotPromise = getSnapshot();
  const reprints = await getOwnedReprints(address);

  const byCollection = new Map<string, ValuedCollection>();
  let cursor: string | null = null;
  let objektCount = 0;
  let excludedUntransferable = 0;
  do {
    const chunk = await getOwnedObjektChunk(address, cursor);
    for (const [objektId, index, serial, flags] of chunk.copies) {
      const info = chunk.collections[index];
      if (!info) continue;
      if ((flags & OWNED_COPY_TRANSFERABLE) === 0) {
        excludedUntransferable += 1;
        continue;
      }
      const reprint = reprints.has(objektId);
      const id = editionKey(info.collectionId, reprint);
      let row = byCollection.get(id);
      if (!row) {
        row = {
          ...info,
          slug: null,
          reprint,
          owned: 0,
          serials: [],
          copiesInExistence: null,
          listings: 0,
          sellers: 0,
          sellersChecked: false,
          floorUsd: null,
          hasQyop: false,
          tier: "unlisted",
          expectedUsd: null,
          trust: 0,
          priceUsd: null,
          adjusted: false,
          estimated: false,
          counted: false,
          valueUsd: null,
          naiveValueUsd: null,
        };
        byCollection.set(id, row);
      }
      row.owned += 1;
      objektCount += 1;
      row.serials.push({
        serial,
        estimated: (flags & OWNED_COPY_SERIAL_ESTIMATED) !== 0,
      });
    }
    cursor = chunk.nextCursor;
  } while (cursor !== null);

  const snap = await snapshotPromise;
  for (const row of byCollection.values()) {
    row.slug = snap.slugByCollectionId.get(row.collectionId) ?? null;
  }
  const sellerCounts = await countSellers(
    snap,
    [...byCollection.values()].flatMap(({ slug, reprint, owned }) =>
      slug ? [{ slug: editionKey(slug, reprint), owned }] : [],
    ),
  );
  const byTier = Object.fromEntries(
    ([...PRICED_TIERS, "unpriced", "unlisted"] as const).map((tier) => [
      tier,
      { collections: 0, valueUsd: 0 },
    ]),
  ) as InventoryValueResponse["totals"]["byTier"];
  let naiveValueUsd = 0;
  let valueUsd = 0;
  let estimatedUsd = 0;

  for (const row of byCollection.values()) {
    row.serials.sort((a, b) => a.serial - b.serial);
    const key = row.slug && editionKey(row.slug, row.reprint);
    const entry = key ? snap.market.get(key) : undefined;
    row.copiesInExistence = key ? (snap.copiesBySlug.get(key) ?? null) : null;
    row.listings = entry?.count ?? 0;
    row.floorUsd = entry?.minPrice ?? null;
    row.hasQyop = entry?.hasQyop ?? false;
    const count = (key && sellerCounts.get(key)) || {
      sellers: 0,
      checked: false,
    };
    row.sellers = count.sellers;
    row.sellersChecked = count.checked;
    row.trust = trustFor(row.sellers, row.copiesInExistence ?? undefined);
    row.tier = tierFor(entry, count);
    row.expectedUsd = key ? (snap.expectedBySlug.get(key) ?? null) : null;
    row.priceUsd = key ? priceNow(snap, key, row.sellers) : null;
    row.counted = row.priceUsd !== null;
    row.estimated = row.counted && row.floorUsd === null;
    row.adjusted =
      row.priceUsd !== null &&
      row.floorUsd !== null &&
      row.priceUsd < row.floorUsd * 0.95;
    row.valueUsd = row.priceUsd !== null ? row.priceUsd * row.owned : null;
    row.naiveValueUsd = row.floorUsd !== null ? row.floorUsd * row.owned : null;
    byTier[row.tier].collections += 1;
    byTier[row.tier].valueUsd += row.valueUsd ?? 0;
    naiveValueUsd += row.naiveValueUsd ?? 0;
    valueUsd += row.valueUsd ?? 0;
    if (row.estimated) estimatedUsd += row.valueUsd ?? 0;
  }

  return {
    nickname,
    address,
    valuedAt: new Date().toISOString(),
    marketFetchedAt: new Date(snap.fetchedAt).toISOString(),
    totals: {
      objekts: objektCount,
      excludedUntransferable,
      collections: byCollection.size,
      valueUsd,
      estimatedUsd,
      naiveValueUsd,
      byTier,
    },
    collections: [...byCollection.values()].sort(
      (a, b) => (b.valueUsd ?? -1) - (a.valueUsd ?? -1),
    ),
  };
}

export type CollectionMarketDetail = {
  stats: {
    total: number;
    floorPrice: number | null;
    medianPrice: number | null;
    maxPrice: number | null;
    sellers: number;
  };
  listings: {
    price: number | null;
    currency: string | null;
    usdPrice: number | null;
    isQyop: boolean;
    serial: number | null;
    transferable: boolean | null;
    seller: string | null;
    note: string | null;
    createdAt: string;
  }[];
  history: {
    date: string;
    floorUsd: number;
    medianUsd: number;
    listingCount: number;
  }[];
  /** Trade posts that offer (have) or want it; null when that call failed. */
  tradePosts: { have: number; want: number } | null;
  /** Copies in existence, and how many can be sent; null when that failed. */
  copies: { total: number; transferable: number } | null;
  /** It has originals and reprints, and this is one of the two. */
  split: boolean;
};

type RawListing = Omit<CollectionMarketDetail["listings"][number], "seller"> & {
  objektId?: string | null;
  list?: {
    profile?: { nickname?: string | null; address?: string | null } | null;
  } | null;
};
const LISTINGS_PAGE = 100;
/** Pages read to tell a collection's editions apart. */
const LISTINGS_PAGES = 5;

const listingsPage = (slug: string, offset: number) =>
  getJson<{ items: RawListing[] }>(
    `/market/${encodeURIComponent(slug)}/listings?sortBy=price&sortDir=asc&limit=${LISTINGS_PAGE}&offset=${offset}`,
  );

/** The detail of a reprinted collection's originals, or of its reprints. */
async function getEditionMarketDetail(
  snap: Snapshot,
  slug: string,
  reprint: boolean,
): Promise<CollectionMarketDetail> {
  const encoded = encodeURIComponent(slug);
  const readListings = async () => {
    const all: RawListing[] = [];
    for (let page = 0; page < LISTINGS_PAGES; page++) {
      const { items } = await listingsPage(slug, page * LISTINGS_PAGE);
      all.push(...items);
      if (items.length < LISTINGS_PAGE) break;
    }
    const reprints = await findReprints(all.flatMap((l) => l.objektId ?? []));
    return all.filter((l) => reprints.has(l.objektId ?? "") === reprint);
  };
  const [items, points, metadata] = await Promise.all([
    readListings(),
    reprint ? [] : getHistory(slug, "30d"),
    getJson<{ total: number; transferable: number }>(
      `/collections/${encoded}/metadata`,
    ).catch(() => null),
  ]);
  const stats = listingStats(
    items.map((l) => ({
      usdPrice: l.usdPrice,
      isQyop: l.isQyop,
      seller: l.list?.profile?.address ?? null,
    })),
  );
  const reprints = snap.reprintCopies.get(
    snap.collectionIdBySlug.get(slug) ?? "",
  );
  return {
    split: true,
    stats,
    listings: items.slice(0, LISTINGS_PAGE).map(toListing),
    history: editionHistory(
      points,
      reprint,
      { count: stats.total, minPrice: stats.floorPrice },
      utcDay(),
    ),
    // Trade posts name a collection, not which of its editions.
    tradePosts: null,
    copies: reprint
      ? (reprints ?? null)
      : metadata && {
          total: Math.max(0, metadata.total - (reprints?.total ?? 0)),
          transferable: Math.max(
            0,
            metadata.transferable - (reprints?.transferable ?? 0),
          ),
        },
  };
}

const utcDay = (at = Date.now()) => new Date(at).toISOString().slice(0, 10);

const toListing = (
  item: RawListing,
): CollectionMarketDetail["listings"][number] => ({
  price: item.price,
  currency: item.currency,
  usdPrice: item.usdPrice,
  isQyop: item.isQyop,
  serial: item.serial,
  transferable: item.transferable,
  seller: item.list?.profile?.nickname ?? null,
  note: item.note,
  createdAt: item.createdAt,
});

/**
 * One collection's stats, cheapest 100 listings, 30-day history, trade post
 * counts and copies, uncached. For a reprinted collection, those of its
 * originals, or of its reprints.
 */
export async function getCollectionMarketDetail(
  slug: string,
  reprint = false,
): Promise<CollectionMarketDetail> {
  const snap = await getSnapshot();
  if (reprint || isSplit(snap, slug)) {
    return getEditionMarketDetail(snap, slug, reprint);
  }
  const encoded = encodeURIComponent(slug);
  const [stats, listings, history, tradePosts, copies] = await Promise.all([
    getJson<CollectionMarketDetail["stats"]>(`/market/${encoded}/stats`),
    listingsPage(slug, 0),
    getJson<{ points: CollectionMarketDetail["history"] }>(
      `/market/${encoded}/history?range=30d`,
    ),
    // Extra context only: the dialog still works without it.
    getJson<{ have: number; want: number }>(
      `/trade/collections/${encoded}/post-counts`,
    ).catch(() => null),
    getJson<{ total: number; transferable: number }>(
      `/collections/${encoded}/metadata`,
    ).catch(() => null),
  ]);
  return {
    split: false,
    stats,
    listings: listings.items.map(toListing),
    history: history.points,
    tradePosts,
    copies: copies && {
      total: copies.total,
      transferable: copies.transferable,
    },
  };
}

export type HistoryRange = "7d" | "30d" | "90d" | "all";
export const HISTORY_RANGES: HistoryRange[] = ["7d", "30d", "90d", "all"];
/** Tiers with a price, so the only ones a value history can be drawn for. */
const PRICED_TIERS = ["liquid", "thin", "few", "unchecked"] as const;
export type PricedTier = (typeof PRICED_TIERS)[number];

export type WalletHistoryRequest = {
  range: HistoryRange;
  items: { slug: string; owned: number; reprint?: boolean }[];
  /** The wallet, to replay its transfers; without it, today's copies only. */
  address?: string;
};

export type WalletHistoryResponse = {
  dates: string[];
  /**
   * The value per day with price changes only: a collection counts
   * at its first known price on the days before it was first listed, so
   * getting listed doesn't look like growth. This is the line people see.
   */
  priceFloorUsd: number[];
  /**
   * What the wallet actually held each day, at that day's prices (same price
   * rules as priceFloorUsd), from its transfers. Null without an address,
   * or when the transfers couldn't be read back to the range's start.
   */
  held: { floorUsd: number[]; objekts: number[]; transfers: number } | null;
  /**
   * Per collection, its price on its first record in the range and its
   * price now, for "biggest movers" lists.
   */
  changes: {
    slug: string;
    reprint: boolean;
    fromDate: string;
    fromUsd: number;
    toUsd: number;
  }[];
};

type HistoryPoint = CollectionMarketDetail["history"][number];
const historyCache = new Map<
  string,
  { fetchedAt: number; points: HistoryPoint[] }
>();
const HISTORY_CONCURRENCY = 6;
const HISTORY_CACHE_MAX = 5000;

async function getHistory(
  slug: string,
  range: HistoryRange,
): Promise<HistoryPoint[]> {
  const key = `${slug}:${range}`;
  const cached = historyCache.get(key);
  if (cached && Date.now() - cached.fetchedAt < SNAPSHOT_TTL_MS) {
    return cached.points;
  }
  const { points } = await getJson<{ points: HistoryPoint[] }>(
    `/market/${encodeURIComponent(slug)}/history?range=${range}`,
  );
  // Deleted first, so it goes to the back of the line for trimming.
  historyCache.delete(key);
  historyCache.set(key, { fetchedAt: Date.now(), points });
  trim(historyCache, HISTORY_CACHE_MAX);
  return points;
}

// A wallet's transfers, from objekt.top's /transfers/{address}: 150 a page,
// newest first. A 3-month-old wallet fit in one page. Cached per address;
// a refresh only reads pages until it reaches a transfer it already has.

type WalletTransfer = {
  id: string;
  /** UTC day, YYYY-MM-DD. */
  date: string;
  slug: string;
  tokenId: string;
  /** +1 received, -1 sent. */
  delta: 1 | -1;
};
type TransferLog = {
  fetchedAt: number;
  /** Newest first. */
  rows: WalletTransfer[];
  ids: Set<string>;
  /** Where to read older pages from; null once the first transfer is in. */
  cursor: { timestamp: string; id: string } | null | undefined;
};
type TransferPage = {
  results?: {
    transfer: { id: string; from: string; to: string; timestamp: string };
    objekt: { id: string; slug: string; transferable: boolean };
  }[];
  nextCursor?: { timestamp: string; id: string } | null;
};
const TRANSFERS_TTL_MS = 5 * 60 * 1000;
/** Pages read per request, so a huge wallet can't run up objekt.top's load. */
const TRANSFER_PAGES_PER_READ = 10;
const TRANSFER_LOGS_MAX = 100;
const transferLogs = new Map<string, TransferLog>();

async function transferPage(
  address: string,
  cursor: { timestamp: string; id: string } | undefined,
) {
  const params = new URLSearchParams({ type: "all" });
  if (cursor) {
    params.set("cursor[timestamp]", cursor.timestamp);
    params.set("cursor[id]", cursor.id);
  }
  const page = await getJson<TransferPage>(`/transfers/${address}?${params}`);
  const rows: WalletTransfer[] = [];
  for (const { transfer, objekt } of page.results ?? []) {
    // The headline only counts objekts that are transferable (today), so
    // the history replays only those.
    if (!objekt.transferable || transfer.from === transfer.to) continue;
    rows.push({
      id: transfer.id,
      date: transfer.timestamp.slice(0, 10),
      slug: objekt.slug,
      tokenId: objekt.id,
      delta: transfer.to === address ? 1 : -1,
    });
  }
  // Rows dropped above still need their ids, to know where a refresh stops.
  const ids = (page.results ?? []).map((r) => r.transfer.id);
  return { rows, ids, next: page.nextCursor ?? null };
}

/**
 * The wallet's transfers back to `since` (YYYY-MM-DD; "" for all), or null
 * if that takes more pages than one read allows.
 */
async function walletTransfers(
  address: string,
  since: string,
): Promise<WalletTransfer[] | null> {
  let log = transferLogs.get(address);
  let pages = 0;
  if (!log) {
    log = {
      fetchedAt: Date.now(),
      rows: [],
      ids: new Set(),
      cursor: undefined,
    };
    transferLogs.set(address, log);
    trim(transferLogs, TRANSFER_LOGS_MAX);
  } else if (Date.now() - log.fetchedAt > TRANSFERS_TTL_MS) {
    // New transfers since the last read: stop at the first one we know.
    const fresh: WalletTransfer[] = [];
    let reached = false;
    let cursor: { timestamp: string; id: string } | undefined;
    for (; pages < TRANSFER_PAGES_PER_READ; pages++) {
      const page = await transferPage(address, cursor);
      const known = page.ids.findIndex((id) => log?.ids.has(id));
      const newIds = known === -1 ? page.ids : page.ids.slice(0, known);
      const newSet = new Set(newIds);
      fresh.push(...page.rows.filter((r) => newSet.has(r.id)));
      for (const id of newIds) log.ids.add(id);
      if (known !== -1 || !page.next) {
        reached = true;
        break;
      }
      cursor = page.next;
    }
    if (!reached) {
      // Too many new transfers to bridge the gap: start over next time.
      transferLogs.delete(address);
      return null;
    }
    log.rows = [...fresh, ...log.rows];
    log.fetchedAt = Date.now();
  }
  const covered = () =>
    log.cursor === null ||
    (log.cursor !== undefined &&
      since !== "" &&
      log.cursor.timestamp.slice(0, 10) < since);
  for (; !covered() && pages < TRANSFER_PAGES_PER_READ; pages++) {
    const page = await transferPage(address, log.cursor ?? undefined);
    log.rows.push(...page.rows);
    for (const id of page.ids) log.ids.add(id);
    log.cursor = page.next;
  }
  if (!covered()) return null;
  return log.rows.filter((r) => r.date >= since);
}

const RANGE_DAYS: Record<HistoryRange, number | null> = {
  "7d": 7,
  "30d": 30,
  "90d": 90,
  all: null,
};

/** Each edition's history, by its editionKey. */
async function fetchHistories(
  snap: Snapshot,
  slugs: string[],
  range: HistoryRange,
): Promise<(HistoryPoint[] | null)[]> {
  const results: (HistoryPoint[] | null)[] = new Array(slugs.length).fill(null);
  let next = 0;
  await Promise.all(
    Array.from({ length: Math.min(HISTORY_CONCURRENCY, slugs.length) }, () =>
      (async () => {
        while (next < slugs.length) {
          const index = next++;
          const key = slugs[index];
          const { id: slug, reprint } = fromEditionKey(key);
          try {
            // None of a reprint's record is its own, so don't ask for it.
            const points = reprint ? [] : await getHistory(slug, range);
            results[index] = isSplit(snap, key)
              ? editionHistory(points, reprint, snap.market.get(key), utcDay())
              : points;
          } catch {
            results[index] = null;
          }
        }
      })(),
    ),
  );
  return results;
}

/** Collections only held in the past, priced for the held line at most. */
const PAST_HISTORY_LIMIT = 100;

/**
 * What a collection's copies were worth on each recorded day. objekt.top
 * records a day's floor, median and listing count, not its sellers, so those
 * are guessed and the price is how far the floor moved from today's, as far
 * as the sellers back it, and the rest of the way how far `market` did (see
 * pastPrice). Approximate by nature.
 */
function pastPricer(
  snap: Snapshot,
  slug: string,
  points: readonly HistoryPoint[],
  count: SellerCount | undefined,
): {
  now: number;
  move: (point: HistoryPoint) => { ratio: number; trust: number };
  on: (point: HistoryPoint, market?: number) => number;
} {
  const last = points[points.length - 1];
  const floorNow = snap.market.get(slug)?.minPrice ?? last.floorUsd;
  // Sold out since its last record: that day's price still stands.
  const sellersNow = count?.sellers || guessPastSellers(last);
  const copies = snap.copiesBySlug.get(slug);
  const now =
    fairPrice({
      floor: floorNow,
      sellers: sellersNow,
      copies,
      expected: snap.expectedBySlug.get(slug),
    }) ?? 0;
  const moved = (point: HistoryPoint) => ({
    floorNow,
    sellersNow,
    floorThen: point.floorUsd,
    sellersThen: guessPastSellers(point),
    copies,
  });
  return {
    now,
    move: (point) =>
      floorNow > 0 && point.floorUsd > 0
        ? pastMove(moved(point))
        : { ratio: 1, trust: 0 },
    on: (point, market) =>
      pastPrice({ priceNow: now, market, ...moved(point) }),
  };
}

/** Transfers with their slug as an editionKey. */
async function byEdition(
  snap: Snapshot,
  transfers: WalletTransfer[],
): Promise<WalletTransfer[]> {
  const maybe = transfers.filter((t) => isSplit(snap, t.slug));
  const reprints = await findReprints(maybe.map((t) => t.tokenId));
  if (reprints.size === 0) return transfers;
  return transfers.map((t) =>
    reprints.has(t.tokenId) ? { ...t, slug: editionKey(t.slug, true) } : t,
  );
}

/**
 * The wallet's value per day: each collection's price × copies owned. A day a
 * collection has no record (nothing listed) carries its last known price
 * forward; days before its first record count at that first price.
 */
export async function getWalletHistory({
  range,
  items: requested,
  address,
}: WalletHistoryRequest): Promise<WalletHistoryResponse> {
  const snap = await getSnapshot();
  const items = requested.map(({ slug, owned, reprint }) => ({
    slug: editionKey(slug, reprint),
    owned,
  }));
  const days = RANGE_DAYS[range];
  const since =
    days === null
      ? ""
      : new Date(Date.now() - days * 86_400_000).toISOString().slice(0, 10);
  const [results, transfers] = await Promise.all([
    fetchHistories(
      snap,
      items.map((item) => item.slug),
      range,
    ),
    address
      ? walletTransfers(address.toLowerCase(), since)
          .then((all) => all && byEdition(snap, all))
          .catch(() => null)
      : null,
  ]);

  const sellers = await countSellers(snap, items);
  // Collections the wallet held during the range but doesn't now.
  const ownedNow = new Set(items.map((item) => item.slug));
  const pastSlugs = [
    ...new Set(
      (transfers ?? [])
        .map((t) => t.slug)
        .filter(
          (slug) =>
            !ownedNow.has(slug) && snap.market.get(slug)?.minPrice != null,
        ),
    ),
  ].slice(0, PAST_HISTORY_LIMIT);
  const pastSellers = await countSellers(
    snap,
    pastSlugs.map((slug) => ({ slug, owned: 1 })),
    PAST_HISTORY_LIMIT,
  );
  const pastResults = await fetchHistories(snap, pastSlugs, range);

  const dates = [
    ...new Set(
      [...results, ...pastResults].flatMap(
        (points) => points?.map((p) => p.date) ?? [],
      ),
    ),
  ].sort();
  const dayIndex = new Map(dates.map((date, i) => [date, i]));
  const pricers = items.map((item, i) => {
    const points = results[i];
    return points?.length
      ? pastPricer(snap, item.slug, points, sellers.get(item.slug))
      : null;
  });
  // How the wallet's prices as a whole compare with today's, each day.
  // Reprints apart: a new one's falling price says nothing about originals.
  type Moves = { ratio: number; trust: number }[][];
  const moves: Moves = dates.map(() => []);
  const reprintMoves: Moves = dates.map(() => []);
  pricers.forEach((price, i) => {
    const points = results[i];
    if (!price || !points) return;
    const into = snap.reprintSlugs.has(items[i].slug) ? reprintMoves : moves;
    const byDay = new Map(points.map((p) => [p.date, p]));
    let last: HistoryPoint | null = null;
    dates.forEach((date, d) => {
      last = byDay.get(date) ?? last;
      if (last) into[d].push(price.move(last));
    });
  });
  const originalMarket = moves.map(marketMove);
  const reprintMarket = reprintMoves.map(marketMove);
  const marketOf = (slug: string) =>
    snap.reprintSlugs.has(slug) ? reprintMarket : originalMarket;
  const priceFloorUsd = new Array<number>(dates.length).fill(0);
  const changes: WalletHistoryResponse["changes"] = [];

  items.forEach((item, i) => {
    const points = results[i];
    const price = pricers[i];
    if (!price || !points) return;
    const market = marketOf(item.slug);
    const { id: slug, reprint } = fromEditionKey(item.slug);
    changes.push({
      slug,
      reprint,
      fromDate: points[0].date,
      fromUsd: price.on(points[0]),
      toUsd: price.now,
    });
    const byDay = new Map(points.map((p) => [p.date, p]));
    const start = dayIndex.get(points[0].date) ?? 0;
    const first = price.on(points[0], market[start]) * item.owned;
    for (let d = 0; d < start; d++) priceFloorUsd[d] += first;
    let last: HistoryPoint | null = null;
    for (let d = start; d < dates.length; d++) {
      last = byDay.get(dates[d]) ?? last;
      if (!last) continue;
      // The line ends on the headline's price.
      const each =
        d === dates.length - 1 ? price.now : price.on(last, market[d]);
      priceFloorUsd[d] += each * item.owned;
    }
  });

  // The held line: replay transfers backwards from today's copies. Copies
  // at the end of day D = today's − what came in after D + what went out.
  let held: WalletHistoryResponse["held"] = null;
  if (transfers) {
    const floorUsd = new Array<number>(dates.length).fill(0);
    const objekts = new Array<number>(dates.length).fill(0);
    const deltas = new Map<string, WalletTransfer[]>();
    for (const t of transfers) {
      const list = deltas.get(t.slug) ?? [];
      list.push(t);
      deltas.set(t.slug, list);
    }
    const lines = [
      ...items.map((item, i) => ({
        slug: item.slug,
        owned: item.owned,
        points: results[i],
        count: sellers.get(item.slug),
      })),
      ...pastSlugs.map((slug, i) => ({
        slug,
        owned: 0,
        points: pastResults[i],
        count: pastSellers.get(slug),
      })),
    ];
    for (const line of lines) {
      const points = line.points;
      if (!points?.length) continue;
      const price = pastPricer(snap, line.slug, points, line.count);
      const market = marketOf(line.slug);
      const byDay = new Map(points.map((p) => [p.date, p]));
      const start = dayIndex.get(points[0].date) ?? 0;
      // Newest first, like the log.
      const trades = deltas.get(line.slug) ?? [];
      let copies = line.owned;
      let m = 0;
      let last: HistoryPoint | null = null;
      const priceOn: number[] = new Array(dates.length);
      for (let d = 0; d < dates.length; d++) {
        last = byDay.get(dates[d]) ?? last;
        priceOn[d] =
          d === dates.length - 1
            ? price.now
            : price.on(last ?? points[0], market[Math.max(d, start)]);
      }
      for (let d = dates.length - 1; d >= 0; d--) {
        while (m < trades.length && trades[m].date > dates[d]) {
          copies -= trades[m].delta;
          m++;
        }
        const n = Math.max(0, copies);
        floorUsd[d] += priceOn[d] * n;
        objekts[d] += n;
      }
    }
    held = { floorUsd, objekts, transfers: transfers.length };
  }

  return {
    dates,
    priceFloorUsd,
    held,
    changes,
  };
}
