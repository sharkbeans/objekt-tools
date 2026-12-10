// Dev-only: price a wallet against objekt.top's public market API, to judge
// whether its listings are good enough for an "inventory value" figure.
// Not used by any production page. See /dev/inventory-value.
//
// objekt.top's market is the asking prices in users' "Discoverable" Sale
// lists. There are no sale prices anywhere: payment happens off-chain.

import { getOwnedObjektChunk } from "@/lib/owned-objekt-list";
import {
  OWNED_COPY_SERIAL_ESTIMATED,
  OWNED_COPY_TRANSFERABLE,
  type OwnedCollectionInfo,
} from "@/lib/owned-objekt-params";

const API = "https://objekt.top/api/v1";
const USER_AGENT = "objekt.my (+https://objekt.my; inventory value)";
const SNAPSHOT_TTL_MS = 30 * 60 * 1000;

// Fair value rules. One seller must not be able to set everyone's value:
/** Fewer listings than this and the price isn't counted in the total. */
export const MIN_COUNTED_LISTINGS = 3;
/** This many listings or more is a "solid" price. */
const SOLID_LISTINGS = 5;
/**
 * A counted price can't be more than this many times the median price of
 * its peers (same artist, season, class, online/offline) with solid prices.
 */
export const PEER_CAP_MULTIPLE = 20;
/** Peers needed before their median is trusted as a reference. */
const MIN_PEERS = 3;

type MarketEntry = {
  slug: string;
  count: number;
  minPrice: number | null;
  hasQyop: boolean;
  listedAt: number;
};

type Snapshot = {
  fetchedAt: number;
  market: Map<string, MarketEntry>;
  slugByCollectionId: Map<string, string>;
  copiesBySlug: Map<string, number>;
  /** Highest price a collection is counted at, from its peers' prices. */
  capBySlug: Map<string, number>;
};

type CollectionMeta = {
  slug: string;
  collectionId: string;
  artist: string;
  season: string;
  class: string;
  onOffline: string;
};

const median = (values: number[]) => {
  const sorted = [...values].sort((a, b) => a - b);
  const mid = sorted.length >> 1;
  return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
};

/**
 * Each collection's price ceiling: PEER_CAP_MULTIPLE × the median floor of
 * its closest peer group that has MIN_PEERS solid prices. Groups go from
 * narrow to wide: artist+season+class+online/offline, then without
 * online/offline, then artist+class only.
 */
function buildCaps(
  collections: CollectionMeta[],
  market: Map<string, MarketEntry>,
): Map<string, number> {
  const keys = (c: CollectionMeta) => [
    `${c.artist}|${c.season}|${c.class}|${c.onOffline}`,
    `${c.artist}|${c.season}|${c.class}`,
    `${c.artist}|${c.class}`,
  ];
  const groups = new Map<string, number[]>();
  for (const c of collections) {
    const entry = market.get(c.slug);
    if (!entry || entry.minPrice === null || entry.count < SOLID_LISTINGS) {
      continue;
    }
    for (const key of keys(c)) {
      const list = groups.get(key);
      if (list) list.push(entry.minPrice);
      else groups.set(key, [entry.minPrice]);
    }
  }
  const medians = new Map<string, number>();
  for (const [key, list] of groups) {
    if (list.length >= MIN_PEERS) medians.set(key, median(list));
  }
  const caps = new Map<string, number>();
  for (const c of collections) {
    for (const key of keys(c)) {
      const peer = medians.get(key);
      if (peer !== undefined) {
        caps.set(c.slug, peer * PEER_CAP_MULTIPLE);
        break;
      }
    }
  }
  return caps;
}

let snapshot: Snapshot | null = null;
let inflight: Promise<Snapshot> | null = null;

async function getJson<T>(path: string): Promise<T> {
  const response = await fetch(`${API}${path}`, {
    headers: { "User-Agent": USER_AGENT, Accept: "application/json" },
    signal: AbortSignal.timeout(60_000),
    cache: "no-store",
  });
  if (!response.ok) {
    throw new Error(`objekt.top ${path} answered ${response.status}`);
  }
  return (await response.json()) as T;
}

/** One shared snapshot of /market, /collections and /collections/rarity. */
async function getSnapshot(): Promise<Snapshot> {
  if (snapshot && Date.now() - snapshot.fetchedAt < SNAPSHOT_TTL_MS) {
    return snapshot;
  }
  inflight ??= (async () => {
    try {
      const [market, collections, rarity] = await Promise.all([
        getJson<MarketEntry[]>("/market"),
        getJson<{ collections: CollectionMeta[] }>(
          "/collections?originals=false&ids=false",
        ),
        getJson<{ slug: string; count: number }[]>("/collections/rarity"),
      ]);
      snapshot = {
        fetchedAt: Date.now(),
        market: new Map(market.map((entry) => [entry.slug, entry])),
        slugByCollectionId: new Map(
          collections.collections.map((c) => [c.collectionId, c.slug]),
        ),
        copiesBySlug: new Map(rarity.map((r) => [r.slug, r.count])),
        capBySlug: new Map(),
      };
      snapshot.capBySlug = buildCaps(collections.collections, snapshot.market);
      return snapshot;
    } finally {
      inflight = null;
    }
  })();
  return inflight;
}

/**
 * A first, deliberately crude tier from what /market alone tells us. The
 * listing count there includes unpriced (QYOP / set-only) listings, so
 * "liquid" here still needs checking against the per-collection details.
 */
export type ValueTier =
  | "liquid" // 5+ listings, priced floor: counted
  | "thin" // 3-4 listings, priced floor: counted
  | "few" // 1-2 listings: shown, never counted in the total
  | "unpriced" // listed, but only QYOP / no price
  | "unlisted"; // nobody is selling it

export type ValuedCollection = OwnedCollectionInfo & {
  slug: string | null;
  /** Transferable copies only: the rest can't be sold, so aren't valued. */
  owned: number;
  serials: { serial: number; estimated: boolean }[];
  copiesInExistence: number | null;
  listings: number;
  floorUsd: number | null;
  hasQyop: boolean;
  tier: ValueTier;
  /** Ceiling from peers' prices; null when there are too few peers. */
  capUsd: number | null;
  /** The floor, held down to the ceiling. Null when there is no floor. */
  priceUsd: number | null;
  /** True when the ceiling cut the floor. */
  capped: boolean;
  /** Counted in the total: a price from MIN_COUNTED_LISTINGS+ listings. */
  counted: boolean;
  /** price × owned copies when counted, otherwise null. */
  valueUsd: number | null;
  /** Raw floor × owned copies, counted or not; null when there is no floor. */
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
    /** The headline: counted collections only, at capped prices. */
    valueUsd: number;
    /** Asking prices of objekts with too few listings, left out. */
    notCountedUsd: number;
    /** Every floor × copies, nothing left out or capped (for comparison). */
    naiveValueUsd: number;
    /** Collections whose price the peer ceiling cut. */
    capped: number;
    /** Counted tiers: value at capped prices. "few": asking prices. */
    byTier: Record<ValueTier, { collections: number; valueUsd: number }>;
  };
  collections: ValuedCollection[];
};

function tierFor(entry: MarketEntry | undefined): ValueTier {
  if (!entry || entry.count === 0) return "unlisted";
  if (entry.minPrice === null) return "unpriced";
  if (entry.count < MIN_COUNTED_LISTINGS) return "few";
  if (entry.count < SOLID_LISTINGS) return "thin";
  return "liquid";
}

/**
 * Valued wallets by address, so a refresh doesn't walk the wallet again
 * (78k objekts take ~5s). In memory like the market snapshot: dev only.
 */
/**
 * The counted price (USD) of each collection, by collectionId ("Divine02
 * HaYeon 306Z"), under the same fair-value rules as a wallet: 3+ listings
 * and the peer ceiling. A collection that wouldn't be counted is left out.
 */
export async function priceCollections(
  collectionIds: readonly string[],
): Promise<Map<string, number>> {
  const snap = await getSnapshot();
  const prices = new Map<string, number>();
  for (const id of collectionIds) {
    const slug = snap.slugByCollectionId.get(id);
    const entry = slug ? snap.market.get(slug) : undefined;
    const tier = tierFor(entry);
    if (!slug || entry?.minPrice == null) continue;
    if (tier !== "liquid" && tier !== "thin") continue;
    const cap = snap.capBySlug.get(slug);
    prices.set(
      id,
      cap === undefined ? entry.minPrice : Math.min(entry.minPrice, cap),
    );
  }
  return prices;
}

const WALLET_TTL_MS = 10 * 60 * 1000;
/** Big wallets are several MB each, so keep only the latest few. */
const WALLET_CACHE_MAX = 20;
const walletCache = new Map<
  string,
  { valuedAt: number; promise: Promise<InventoryValueResponse> }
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
  if (!fresh && hit && Date.now() - hit.valuedAt < WALLET_TTL_MS) {
    // Re-insert so the Map's order stays least recently used first.
    walletCache.delete(key);
    walletCache.set(key, hit);
    return { ...(await hit.promise), nickname };
  }
  const entry = {
    valuedAt: Date.now(),
    promise: computeWallet(nickname, address),
  };
  walletCache.delete(key);
  walletCache.set(key, entry);
  while (walletCache.size > WALLET_CACHE_MAX) {
    const oldest = walletCache.keys().next().value;
    if (oldest === undefined) break;
    walletCache.delete(oldest);
  }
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

  const byCollection = new Map<string, ValuedCollection>();
  let cursor: string | null = null;
  let objektCount = 0;
  let excludedUntransferable = 0;
  do {
    const chunk = await getOwnedObjektChunk(address, cursor);
    for (const [, index, serial, flags] of chunk.copies) {
      const info = chunk.collections[index];
      if (!info) continue;
      if ((flags & OWNED_COPY_TRANSFERABLE) === 0) {
        excludedUntransferable += 1;
        continue;
      }
      let row = byCollection.get(info.collectionId);
      if (!row) {
        row = {
          ...info,
          slug: null,
          owned: 0,
          serials: [],
          copiesInExistence: null,
          listings: 0,
          floorUsd: null,
          hasQyop: false,
          tier: "unlisted",
          capUsd: null,
          priceUsd: null,
          capped: false,
          counted: false,
          valueUsd: null,
          naiveValueUsd: null,
        };
        byCollection.set(info.collectionId, row);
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
  const byTier = Object.fromEntries(
    (["liquid", "thin", "few", "unpriced", "unlisted"] as const).map((tier) => [
      tier,
      { collections: 0, valueUsd: 0 },
    ]),
  ) as InventoryValueResponse["totals"]["byTier"];
  let naiveValueUsd = 0;
  let valueUsd = 0;
  let notCountedUsd = 0;
  let capped = 0;

  for (const row of byCollection.values()) {
    row.serials.sort((a, b) => a.serial - b.serial);
    row.slug = snap.slugByCollectionId.get(row.collectionId) ?? null;
    const entry = row.slug ? snap.market.get(row.slug) : undefined;
    row.copiesInExistence = row.slug
      ? (snap.copiesBySlug.get(row.slug) ?? null)
      : null;
    row.listings = entry?.count ?? 0;
    row.floorUsd = entry?.minPrice ?? null;
    row.hasQyop = entry?.hasQyop ?? false;
    row.tier = tierFor(entry);
    row.naiveValueUsd = row.floorUsd !== null ? row.floorUsd * row.owned : null;
    row.capUsd = row.slug ? (snap.capBySlug.get(row.slug) ?? null) : null;
    row.priceUsd =
      row.floorUsd === null
        ? null
        : row.capUsd === null
          ? row.floorUsd
          : Math.min(row.floorUsd, row.capUsd);
    row.capped = row.priceUsd !== null && row.priceUsd < (row.floorUsd ?? 0);
    row.counted = row.tier === "liquid" || row.tier === "thin";
    row.valueUsd =
      row.counted && row.priceUsd !== null ? row.priceUsd * row.owned : null;
    byTier[row.tier].collections += 1;
    byTier[row.tier].valueUsd += row.counted
      ? (row.valueUsd ?? 0)
      : (row.naiveValueUsd ?? 0);
    naiveValueUsd += row.naiveValueUsd ?? 0;
    valueUsd += row.valueUsd ?? 0;
    if (row.tier === "few") notCountedUsd += row.naiveValueUsd ?? 0;
    if (row.counted && row.capped) capped += 1;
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
      notCountedUsd,
      naiveValueUsd,
      capped,
      byTier,
    },
    // Counted first by value, then the left-out ones by asking price.
    collections: [...byCollection.values()].sort(
      (a, b) =>
        (b.valueUsd ?? -1) - (a.valueUsd ?? -1) ||
        (b.naiveValueUsd ?? -1) - (a.naiveValueUsd ?? -1),
    ),
  };
}

const RATES_TTL_MS = 60 * 60 * 1000;
let rates: { at: number; usdPerUnit: Record<string, number> } | null = null;

/**
 * USD value of one unit of each currency, from the table objekt.top converts
 * sellers' asks with (Frankfurter's daily rates). An old table beats none.
 */
export async function getUsdRates(): Promise<Record<string, number>> {
  if (rates && Date.now() - rates.at < RATES_TTL_MS) return rates.usdPerUnit;
  try {
    const usdPerUnit = await getJson<Record<string, number>>("/market/rates");
    rates = { at: Date.now(), usdPerUnit };
  } catch (error) {
    if (!rates) throw error;
  }
  return rates.usdPerUnit;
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
};

/**
 * One collection's stats, cheapest 100 listings, 30-day history and trade
 * post counts, uncached.
 */
export async function getCollectionMarketDetail(
  slug: string,
): Promise<CollectionMarketDetail> {
  const encoded = encodeURIComponent(slug);
  type RawListing = Omit<
    CollectionMarketDetail["listings"][number],
    "seller"
  > & {
    list?: { profile?: { nickname?: string | null } | null } | null;
  };
  const [stats, listings, history, tradePosts] = await Promise.all([
    getJson<CollectionMarketDetail["stats"]>(`/market/${encoded}/stats`),
    getJson<{ items: RawListing[] }>(
      `/market/${encoded}/listings?sortBy=price&sortDir=asc&limit=100`,
    ),
    getJson<{ points: CollectionMarketDetail["history"] }>(
      `/market/${encoded}/history?range=30d`,
    ),
    // Extra context only: the dialog still works without it.
    getJson<{ have: number; want: number }>(
      `/trade/collections/${encoded}/post-counts`,
    ).catch(() => null),
  ]);
  return {
    stats,
    listings: listings.items.map((item) => ({
      price: item.price,
      currency: item.currency,
      usdPrice: item.usdPrice,
      isQyop: item.isQyop,
      serial: item.serial,
      transferable: item.transferable,
      seller: item.list?.profile?.nickname ?? null,
      note: item.note,
      createdAt: item.createdAt,
    })),
    history: history.points,
    tradePosts,
  };
}

export type HistoryRange = "7d" | "30d" | "90d" | "all";
export const HISTORY_RANGES: HistoryRange[] = ["7d", "30d", "90d", "all"];
/** Tiers with a price, so the only ones a value history can be drawn for. */
export const PRICED_TIERS = ["liquid", "thin", "few"] as const;
export type PricedTier = (typeof PRICED_TIERS)[number];

export type WalletHistoryRequest = {
  range: HistoryRange;
  items: { slug: string; owned: number; tier: PricedTier }[];
  /** The wallet, to replay its transfers; without it, today's copies only. */
  address?: string;
};

export type WalletHistoryResponse = {
  dates: string[];
  /** Per tier, the wallet's value each day at the floor and at the median. */
  series: Record<PricedTier, { floorUsd: number[]; medianUsd: number[] }>;
  /** Collections with a known price each day (after carrying gaps forward). */
  coverage: number[];
  /**
   * Like-for-like: only the collections priced from the first day, so the
   * line moves with prices, not with collections getting listed later.
   */
  basket: { floorUsd: number[]; medianUsd: number[]; size: number };
  /**
   * The counted value per day with price changes only: a collection counts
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
  /** Listings that day across the wallet's collections (records only). */
  listings: number[];
  /**
   * Per collection, its floor on its first record in the range and its
   * last known floor, for "biggest movers" lists.
   */
  changes: { slug: string; fromDate: string; fromUsd: number; toUsd: number }[];
  requested: number;
  failed: number;
};

type HistoryPoint = CollectionMarketDetail["history"][number];
const historyCache = new Map<
  string,
  { fetchedAt: number; points: HistoryPoint[] }
>();
const HISTORY_CONCURRENCY = 6;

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
  historyCache.set(key, { fetchedAt: Date.now(), points });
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
    objekt: { slug: string; transferable: boolean };
  }[];
  nextCursor?: { timestamp: string; id: string } | null;
};
const TRANSFERS_TTL_MS = 5 * 60 * 1000;
/** Pages read per request, so a huge wallet can't run up objekt.top's load. */
const TRANSFER_PAGES_PER_READ = 10;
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

async function fetchHistories(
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
          try {
            results[index] = await getHistory(slugs[index], range);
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
 * The wallet's value per day: each collection's daily floor and median ×
 * copies owned, summed per tier. A day a collection has no record (nothing
 * listed) carries its last known price forward; days before its first
 * record count nothing. Today's copies are used for every day.
 */
export async function getWalletHistory({
  range,
  items,
  address,
}: WalletHistoryRequest): Promise<WalletHistoryResponse> {
  const { capBySlug, market } = await getSnapshot();
  const days = RANGE_DAYS[range];
  const since =
    days === null
      ? ""
      : new Date(Date.now() - days * 86_400_000).toISOString().slice(0, 10);
  const [results, transfers] = await Promise.all([
    fetchHistories(
      items.map((item) => item.slug),
      range,
    ),
    address
      ? walletTransfers(address.toLowerCase(), since).catch(() => null)
      : null,
  ]);

  // Collections the wallet held during the range but doesn't now, counted
  // by the headline's rule (today's listings: 3+).
  const ownedNow = new Map(items.map((item) => [item.slug, item]));
  const pastSlugs = [
    ...new Set(
      (transfers ?? [])
        .filter((t) => !ownedNow.has(t.slug))
        .map((t) => t.slug)
        .filter((slug) => {
          const tier = tierFor(market.get(slug));
          return tier === "liquid" || tier === "thin";
        }),
    ),
  ].slice(0, PAST_HISTORY_LIMIT);
  const pastResults = await fetchHistories(pastSlugs, range);

  const dates = [
    ...new Set(
      [...results, ...pastResults].flatMap(
        (points) => points?.map((p) => p.date) ?? [],
      ),
    ),
  ].sort();
  const dayIndex = new Map(dates.map((date, i) => [date, i]));
  const blank = () => ({
    floorUsd: new Array<number>(dates.length).fill(0),
    medianUsd: new Array<number>(dates.length).fill(0),
  });
  const series: WalletHistoryResponse["series"] = {
    liquid: blank(),
    thin: blank(),
    few: blank(),
  };
  const coverage = new Array<number>(dates.length).fill(0);
  const listings = new Array<number>(dates.length).fill(0);
  const basket = {
    floorUsd: new Array<number>(dates.length).fill(0),
    medianUsd: new Array<number>(dates.length).fill(0),
    size: 0,
  };
  const priceFloorUsd = new Array<number>(dates.length).fill(0);
  const changes: WalletHistoryResponse["changes"] = [];

  items.forEach((item, i) => {
    const points = results[i];
    if (!points?.length) return;
    const cap = capBySlug.get(item.slug) ?? Number.POSITIVE_INFINITY;
    if (item.tier !== "few") {
      changes.push({
        slug: item.slug,
        fromDate: points[0].date,
        fromUsd: Math.min(points[0].floorUsd, cap),
        toUsd: Math.min(points[points.length - 1].floorUsd, cap),
      });
    }
    const byDay = new Map(points.map((p) => [p.date, p]));
    const start = dayIndex.get(points[0].date) ?? 0;
    // Only counted collections make the like-for-like line.
    const inBasket = start === 0 && item.tier !== "few";
    if (inBasket) basket.size += 1;
    if (item.tier !== "few") {
      const first = Math.min(points[0].floorUsd, cap) * item.owned;
      for (let d = 0; d < start; d++) priceFloorUsd[d] += first;
    }
    let last: HistoryPoint | null = null;
    for (let d = start; d < dates.length; d++) {
      const record = byDay.get(dates[d]);
      if (record) listings[d] += record.listingCount;
      last = record ?? last;
      if (!last) continue;
      const floor = Math.min(last.floorUsd, cap) * item.owned;
      const mid = Math.min(last.medianUsd, cap) * item.owned;
      series[item.tier].floorUsd[d] += floor;
      series[item.tier].medianUsd[d] += mid;
      coverage[d] += 1;
      if (item.tier !== "few") priceFloorUsd[d] += floor;
      if (inBasket) {
        basket.floorUsd[d] += floor;
        basket.medianUsd[d] += mid;
      }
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
      ...items.flatMap((item, i) =>
        item.tier === "few"
          ? []
          : [{ slug: item.slug, owned: item.owned, points: results[i] }],
      ),
      ...pastSlugs.map((slug, i) => ({
        slug,
        owned: 0,
        points: pastResults[i],
      })),
    ];
    for (const line of lines) {
      const points = line.points;
      if (!points?.length) continue;
      const cap = capBySlug.get(line.slug) ?? Number.POSITIVE_INFINITY;
      const byDay = new Map(points.map((p) => [p.date, p]));
      // Newest first, like the log.
      const moves = deltas.get(line.slug) ?? [];
      let copies = line.owned;
      let m = 0;
      let last: HistoryPoint | null = null;
      const priceOn: number[] = new Array(dates.length);
      for (let d = 0; d < dates.length; d++) {
        last = byDay.get(dates[d]) ?? last;
        priceOn[d] = Math.min((last ?? points[0]).floorUsd, cap);
      }
      for (let d = dates.length - 1; d >= 0; d--) {
        while (m < moves.length && moves[m].date > dates[d]) {
          copies -= moves[m].delta;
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
    series,
    coverage,
    basket,
    priceFloorUsd,
    held,
    listings,
    changes,
    requested: items.length,
    failed: results.filter((r) => r === null).length,
  };
}
