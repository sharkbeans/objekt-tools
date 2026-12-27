// Numbers the Value tab shows, derived in the browser from the wallet
// valuation and its price history.

import type { ObjektFilterState } from "@/components/objekt/objekt-filter-bar";
import { inventoryFilterMatcher } from "@/lib/inventory-filter-match";
import type {
  InventoryValueResponse,
  PricedTier,
  ValuedCollection,
  ValueTier,
  WalletHistoryResponse,
} from "@/lib/inventory-value";
import { objektMatchesSearch } from "@/lib/objekt-search";
import { editionKey, isReprint } from "@/lib/reprint";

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
const PRICED_TIERS: readonly PricedTier[] = [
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

/** User-facing names for the tiers: how many sellers there are. */
export const CONFIDENCE: Record<
  ValueTier,
  { label: string; bars: 0 | 1 | 2 | 3; hint: string; color: string }
> = {
  liquid: {
    label: "High activity",
    bars: 3,
    hint: "5 or more sellers",
    color: SOLID,
  },
  thin: {
    label: "Medium activity",
    bars: 2,
    hint: "3 or 4 sellers",
    color: THIN,
  },
  few: {
    label: "Low activity",
    bars: 1,
    hint: "1 or 2 sellers",
    color: FEW,
  },
  unchecked: {
    label: "Not checked",
    bars: 0,
    hint: "sellers not checked yet",
    color: OTHER,
  },
  unpriced: {
    label: "Low activity",
    bars: 1,
    hint: "no WTS price",
    color: FEW,
  },
  unlisted: {
    label: "Low activity",
    bars: 1,
    hint: "no WTS listings",
    color: FEW,
  },
};

/** A name for a row: a collection's originals and reprints are two. */
export const rowKey = (c: ValuedCollection) =>
  editionKey(c.collectionId, c.reprint);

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

/**
 * The collections a search and its filters let through. A search can name
 * serials (#1-100), so a collection keeps only the copies that match, and
 * counts only those.
 */
export function filterCollections(
  rows: ValuedCollection[],
  filters: ObjektFilterState,
): ValuedCollection[] {
  const search = filters.search.trim();
  const bySerial = search.includes("#");
  const matches = inventoryFilterMatcher({
    artist: filters.artist,
    member: filters.member,
    season: filters.season,
    class: filters.class,
    onOffline: filters.on_offline,
  });
  const out: ValuedCollection[] = [];
  for (const c of rows) {
    if (!matches({ ...c, serial: 0 })) continue;
    if (!bySerial) {
      if (!search || objektMatchesSearch(c, search)) out.push(c);
      continue;
    }
    const serials = c.serials.filter(({ serial }) =>
      objektMatchesSearch({ ...c, serial }, search),
    );
    if (serials.length === c.serials.length) {
      out.push(c);
    } else if (serials.length > 0) {
      const owned = serials.length;
      out.push({
        ...c,
        serials,
        owned,
        valueUsd:
          c.valueUsd === null || c.priceUsd === null
            ? null
            : c.priceUsd * owned,
      });
    }
  }
  return out;
}

/** Originals and reprints (RS) of a season share its name, not their prices. */
export type Edition = "all" | "originals" | "reprints";

export const ofEdition = (
  rows: ValuedCollection[],
  edition: Edition,
): ValuedCollection[] =>
  edition === "all"
    ? rows
    : rows.filter((c) => isReprint(c) === (edition === "reprints"));

export type Mover = {
  collection: ValuedCollection;
  fromUsd: number;
  toUsd: number;
  change: number;
  /** For one objekt: times the copies owned, it read as one objekt's drop. */
  changeUsd: number;
};

export type Derived = {
  /** The headline: every objekt with a price. */
  totalUsd: number;
  /** Part of the total priced by 5+ sellers. */
  solidUsd: number;
  /** Part of the total priced by 3-4 sellers. */
  thinUsd: number;
  /** Part of the total priced by 1-2 sellers, or estimated without any. */
  fewUsd: number;
  /** Part of the total whose sellers weren't looked up. */
  uncheckedUsd: number;
  /** Objekts in the total. */
  valuedObjekts: number;
  /** No price, and nothing to estimate one by: left out of the total. */
  unvalued: ValuedCollection[];
  unvaluedObjekts: number;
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
    fewUsd: t.few.valueUsd + t.unpriced.valueUsd + t.unlisted.valueUsd,
    uncheckedUsd: t.unchecked.valueUsd,
    valuedObjekts: objekts(counted),
    unvalued,
    unvaluedObjekts: objekts(unvalued),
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
  const bySlug = new Map(
    rows.map((c) => [editionKey(c.slug ?? "", c.reprint), c]),
  );
  const out: Mover[] = [];
  for (const ch of history.changes) {
    const c = bySlug.get(editionKey(ch.slug, ch.reprint));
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
