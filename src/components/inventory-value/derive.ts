// Numbers the UI concepts share, derived in the browser from the wallet
// valuation and its price history. Dev-only, see /dev/inventory-value/concepts.

import type {
  InventoryValueResponse,
  PricedTier,
  ValuedCollection,
  ValueTier,
  WalletHistoryResponse,
} from "@/lib/inventory-value";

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
export const FEW = "#e76624";

/** Tiers with an ask, as in inventory-value.ts (which is server-only). */
export const PRICED_TIERS: readonly PricedTier[] = [
  "liquid",
  "thin",
  "few",
  "unchecked",
];

/** Whether objekt.top has prices for it, so a history can be drawn. */
export const hasAsk = (
  c: ValuedCollection,
): c is ValuedCollection & { slug: string; tier: PricedTier } =>
  c.slug !== null && (PRICED_TIERS as readonly ValueTier[]).includes(c.tier);

/** User-facing names for the tiers: how sure the price is, not jargon. */
export const CONFIDENCE: Record<
  ValueTier,
  { label: string; bars: 0 | 1 | 2 | 3; hint: string; color: string }
> = {
  liquid: {
    label: "Solid",
    bars: 3,
    hint: "5 or more sellers",
    color: SOLID,
  },
  thin: { label: "Thin", bars: 2, hint: "3 or 4 sellers", color: THIN },
  few: { label: "Unsure", bars: 1, hint: "1 or 2 sellers", color: FEW },
  unchecked: {
    label: "Not checked",
    bars: 0,
    hint: "sellers not checked yet",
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

const sellersNote = (c: ValuedCollection) =>
  c.sellersChecked
    ? `${c.sellers} seller${c.sellers === 1 ? "" : "s"}`
    : CONFIDENCE.unchecked.hint;

/** Why a collection sits in its tier, with its own numbers. */
export function tierHint(c: ValuedCollection): string {
  if (c.tier === "unpriced" || c.tier === "unlisted") {
    return CONFIDENCE[c.tier].hint;
  }
  return sellersNote(c);
}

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
  /** For one objekt: times the copies owned, it read as one objekt's drop. */
  changeUsd: number;
};

export type Derived = {
  /** The headline: every objekt somebody asks a price for. */
  totalUsd: number;
  /** Part of the total priced by 5+ sellers. */
  solidUsd: number;
  /** Part of the total priced by 3-4 sellers. */
  thinUsd: number;
  /** Part of the total priced by 1-2 sellers. */
  fewUsd: number;
  /** Part of the total whose sellers weren't looked up. */
  uncheckedUsd: number;
  /** Objekts in the total. */
  valuedObjekts: number;
  /** What those nobody asks a price for would add, by similar objekts. */
  estimatedUsd: number;
  /** Nobody is selling, or only without a price: left out of the total. */
  unvalued: ValuedCollection[];
  unvaluedObjekts: number;
  /** Of those, the ones with too few copies minted to estimate. */
  tooRareObjekts: number;
  /** Counted collections valued well under their lowest ask. */
  adjusted: ValuedCollection[];
  /** Value of every counted copy beyond the first of a collection. */
  sparesUsd: number;
  spareObjekts: number;
  /** The ten dearest objekts' part of the total, each copy its own. */
  top10Share: number;
  /** Counted collections by price each, highest first. */
  priciest: ValuedCollection[];
  members: Group[];
  seasons: Group[];
  classes: Group[];
};

export function derive(data: InventoryValueResponse): Derived {
  const rows = data.collections;
  const counted = rows.filter((c) => c.valueUsd !== null);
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
  const priciest = [...counted].sort(
    (a, b) => (b.priceUsd ?? 0) - (a.priceUsd ?? 0),
  );
  let top10Usd = 0;
  let left = 10;
  for (const c of priciest) {
    const copies = Math.min(left, c.owned);
    top10Usd += (c.priceUsd ?? 0) * copies;
    left -= copies;
    if (left === 0) break;
  }
  return {
    totalUsd,
    solidUsd: t.liquid.valueUsd,
    thinUsd: t.thin.valueUsd,
    fewUsd: t.few.valueUsd,
    uncheckedUsd: t.unchecked.valueUsd,
    valuedObjekts: objekts(counted),
    estimatedUsd: data.totals.estimatedUsd,
    unvalued,
    unvaluedObjekts: objekts(unvalued),
    tooRareObjekts: objekts(unvalued.filter((c) => c.tooRare)),
    adjusted: counted.filter((c) => c.adjusted),
    sparesUsd,
    spareObjekts,
    top10Share: totalUsd > 0 ? top10Usd / totalUsd : 0,
    priciest,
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
    // Under 1% is exchange rates moving, not prices.
    if (Math.abs(ch.toUsd / ch.fromUsd - 1) < 0.01) continue;
    out.push({
      collection: c,
      fromUsd: ch.fromUsd,
      toUsd: ch.toUsd,
      change: ch.toUsd / ch.fromUsd - 1,
      changeUsd: ch.toUsd - ch.fromUsd,
    });
  }
  return out.sort((a, b) => Math.abs(b.changeUsd) - Math.abs(a.changeUsd));
}
