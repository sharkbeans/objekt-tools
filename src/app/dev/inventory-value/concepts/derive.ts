// Numbers the UI concepts share, derived in the browser from the wallet
// valuation and its price history. Dev-only, see /dev/inventory-value/concepts.

import type {
  InventoryValueResponse,
  PricedTier,
  ValuedCollection,
  ValueTier,
  WalletHistoryResponse,
} from "@/lib/dev/inventory-value";

// Dark steps of the reference palette: categorical slots in fixed order,
// status colors kept apart for up/down.
export const SLOT = [
  "#338ced",
  "#e76624",
  "#00a888",
  "#d28e05",
  "#e24d8b",
] as const;
export const OTHER = "#6b6b6b";
export const UP = "#0aac23";
export const DOWN = "#dc3c3d";

/** Tier colors: readable at a glance across a big grid, apart from up/down. */
export const SOLID = "#00a888";
export const THIN = "#d28e05";

/** User-facing names for the tiers: how sure the price is, not jargon. */
export const CONFIDENCE: Record<
  ValueTier,
  { label: string; bars: 0 | 1 | 2 | 3; hint: string; color: string }
> = {
  liquid: {
    label: "Solid",
    bars: 3,
    hint: "5 or more listings",
    color: SOLID,
  },
  thin: { label: "Thin", bars: 2, hint: "3 or 4 listings", color: THIN },
  few: {
    label: "Not counted",
    bars: 1,
    hint: "only 1 or 2 listings, so not counted in the total",
    color: OTHER,
  },
  unpriced: {
    label: "No price",
    bars: 0,
    hint: "listed, but no price set",
    color: OTHER,
  },
  unlisted: {
    label: "Not listed",
    bars: 0,
    hint: "nobody is selling it",
    color: OTHER,
  },
};

export const usd = (n: number | null | undefined, cents?: boolean) =>
  n === null || n === undefined
    ? "—"
    : n.toLocaleString("en-US", {
        style: "currency",
        currency: "USD",
        minimumFractionDigits: cents || Math.abs(n) < 10 ? 2 : 0,
        maximumFractionDigits: cents || Math.abs(n) < 10 ? 2 : 0,
      });

export const pct = (n: number) =>
  `${n > 0 ? "+" : n < 0 ? "−" : ""}${Math.abs(n * 100).toFixed(Math.abs(n) < 0.1 ? 1 : 0)}%`;

export type Group = {
  key: string;
  valueUsd: number;
  objekts: number;
  collections: ValuedCollection[];
};

export function groupBy(
  rows: ValuedCollection[],
  key: (c: ValuedCollection) => string,
): Group[] {
  const map = new Map<string, Group>();
  for (const c of rows) {
    const k = key(c);
    let g = map.get(k);
    if (!g) {
      g = { key: k, valueUsd: 0, objekts: 0, collections: [] };
      map.set(k, g);
    }
    g.valueUsd += c.valueUsd ?? 0;
    g.objekts += c.owned;
    g.collections.push(c);
  }
  return [...map.values()].sort(
    (a, b) => b.valueUsd - a.valueUsd || b.objekts - a.objekts,
  );
}

export type Mover = {
  collection: ValuedCollection;
  fromUsd: number;
  toUsd: number;
  change: number;
  /** Change × copies owned: what it did to this wallet. */
  impactUsd: number;
};

export type Derived = {
  /** The headline: collections with 3+ listings, at capped prices. */
  totalUsd: number;
  /** Part of the total priced by 5+ listings. */
  solidUsd: number;
  /** Part of the total priced by 3-4 listings. */
  thinUsd: number;
  /** Objekts in the total. */
  valuedObjekts: number;
  /** 1-2 listings: shown with their asking price, never counted. */
  fewListings: ValuedCollection[];
  fewListingsObjekts: number;
  /** What those few listings ask, summed: the number we refuse to add. */
  notCountedUsd: number;
  /** Nobody is selling, or only without a price. */
  unvalued: ValuedCollection[];
  unvaluedObjekts: number;
  /** Counted collections whose price the peer ceiling cut. */
  capped: ValuedCollection[];
  /** Value of every counted copy beyond the first of a collection. */
  sparesUsd: number;
  spareObjekts: number;
  /** Counted collections, most valuable first. */
  top: ValuedCollection[];
  top10Share: number;
  /** Counted collections by price each, highest first: for the share card. */
  priciest: ValuedCollection[];
  members: Group[];
  seasons: Group[];
  classes: Group[];
};

export function derive(data: InventoryValueResponse): Derived {
  const rows = data.collections;
  const counted = rows.filter((c) => c.valueUsd !== null);
  const fewListings = rows.filter((c) => c.tier === "few");
  const unvalued = rows.filter((c) => c.priceUsd === null);
  const totalUsd = data.totals.valueUsd;
  const t = data.totals.byTier;
  let sparesUsd = 0;
  let spareObjekts = 0;
  for (const c of counted) {
    if (c.owned > 1) {
      sparesUsd += (c.priceUsd ?? 0) * (c.owned - 1);
      spareObjekts += c.owned - 1;
    }
  }
  const objekts = (list: ValuedCollection[]) =>
    list.reduce((n, c) => n + c.owned, 0);
  const top10 = counted
    .slice(0, 10)
    .reduce((sum, c) => sum + (c.valueUsd ?? 0), 0);
  return {
    totalUsd,
    solidUsd: t.liquid.valueUsd,
    thinUsd: t.thin.valueUsd,
    valuedObjekts: objekts(counted),
    fewListings,
    fewListingsObjekts: objekts(fewListings),
    notCountedUsd: data.totals.notCountedUsd,
    unvalued,
    unvaluedObjekts: objekts(unvalued),
    capped: counted.filter((c) => c.capped),
    sparesUsd,
    spareObjekts,
    top: counted,
    top10Share: totalUsd > 0 ? top10 / totalUsd : 0,
    priciest: [...counted].sort(
      (a, b) => (b.priceUsd ?? 0) - (a.priceUsd ?? 0),
    ),
    members: groupBy(rows, (c) => c.member),
    seasons: groupBy(rows, (c) => c.season),
    classes: groupBy(rows, (c) => c.class),
  };
}

export function movers(
  rows: ValuedCollection[],
  history: WalletHistoryResponse | null,
): Mover[] {
  if (!history) return [];
  const bySlug = new Map(rows.map((c) => [c.slug, c]));
  const out: Mover[] = [];
  for (const ch of history.changes) {
    const c = bySlug.get(ch.slug);
    // Only collections priced from the range's first day: a collection
    // first listed mid-range has no real "before" price.
    if (!c || ch.fromDate !== history.dates[0] || ch.fromUsd <= 0) continue;
    if (ch.toUsd === ch.fromUsd) continue;
    out.push({
      collection: c,
      fromUsd: ch.fromUsd,
      toUsd: ch.toUsd,
      change: ch.toUsd / ch.fromUsd - 1,
      impactUsd: (ch.toUsd - ch.fromUsd) * c.owned,
    });
  }
  return out.sort((a, b) => Math.abs(b.impactUsd) - Math.abs(a.impactUsd));
}

/** Wallet total per day: the counted tiers only, like the headline. */
export function dailyTotal(h: WalletHistoryResponse): number[] {
  const tiers: PricedTier[] = ["liquid", "thin"];
  return h.dates.map((_, d) =>
    tiers.reduce((sum, t) => sum + h.series[t].floorUsd[d], 0),
  );
}
