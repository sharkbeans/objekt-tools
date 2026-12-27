// Who sells what on objekt.top. /market counts a collection's listings, but
// half of those name no price and one person can have many, so it says little
// about how sure a price is. Asking per collection takes 14,000 requests; but
// the whole market is ~550 sale lists, which can be read whole. Their entries
// should add up to /market's counts, which tells us when one is missing.

import type { MarketEntry, SellerCheck } from "@/lib/inventory-market-api";
import type { Ask } from "@/lib/market-asks";
import type { SellerListing } from "@/lib/reprint-market";

/** One objekt on a sale list. */
export type SaleEntry = {
  slug: string;
  /** Cosmo's name for the collection, "Atom01 SeoYeon 101Z". */
  collectionId: string;
  objekt: string;
  /** In the list's currency; null for none, or "quote your own price". */
  price: number | null;
};

export type SaleList = { seller: string; currency: string | null };

/** RFC 4180 rows: quoted fields may hold commas, quotes and newlines. */
function csvRows(csv: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = "";
  let quoted = false;
  for (let i = 0; i < csv.length; i++) {
    const c = csv[i];
    if (quoted) {
      if (c !== '"') field += c;
      else if (csv[i + 1] === '"') {
        field += '"';
        i++;
      } else quoted = false;
    } else if (c === '"') quoted = true;
    else if (c === ",") {
      row.push(field);
      field = "";
    } else if (c === "\n") {
      row.push(field.endsWith("\r") ? field.slice(0, -1) : field);
      rows.push(row);
      row = [];
      field = "";
    } else field += c;
  }
  if (field !== "" || row.length > 0) rows.push([...row, field]);
  return rows;
}

/** The objekts in a sale list's CSV export. */
export function parseSaleList(list: string, csv: string): SaleEntry[] {
  const [header, ...rows] = csvRows(csv);
  const at = (name: string) => header?.indexOf(name) ?? -1;
  const [slug, collection, token, price, qyop] = [
    at("collection_slug"),
    at("collection_id"),
    at("token_id"),
    at("price"),
    at("is_qyop"),
  ];
  if (slug === -1 || token === -1 || price === -1 || qyop === -1) {
    throw new Error("objekt.top's list export has different columns");
  }
  return rows.flatMap((row, i) =>
    row[slug]
      ? [
          {
            slug: row[slug],
            collectionId: row[collection] ?? "",
            // Entries without a token (a collection, not a copy) are distinct.
            objekt: row[token] || `${list}:${i}`,
            price:
              Number(row[price]) > 0 && row[qyop] !== "true"
                ? Number(row[price])
                : null,
          },
        ]
      : [],
  );
}

type Tally = { objekts: Set<string>; sellers: Set<string> };

/** Objekts on sale and the sellers naming a price, per collection. */
function tallyUp(
  lists: ReadonlyMap<string, SaleList>,
  contents: ReadonlyMap<string, readonly SaleEntry[]>,
): Map<string, Tally> {
  const tallies = new Map<string, Tally>();
  for (const [list, entries] of contents) {
    const seller = lists.get(list)?.seller;
    if (seller === undefined) continue;
    for (const { slug, objekt, price } of entries) {
      let tally = tallies.get(slug);
      if (!tally) {
        tally = { objekts: new Set(), sellers: new Set() };
        tallies.set(slug, tally);
      }
      // One objekt on two of a seller's lists is one listing.
      tally.objekts.add(objekt);
      if (price !== null) tally.sellers.add(seller);
    }
  }
  return tallies;
}

export type SellerScan = {
  /** Every sale list found: next time's head start. */
  lists: Map<string, SaleList>;
  /** Collections whose every listing is accounted for. */
  sellers: Map<string, SellerCheck>;
  /** Every copy with a price on it. */
  asks: Ask[];
  /** Everything on every list, priced or not. */
  listings: SellerListing[];
  /** Sellers with a list that couldn't be read. */
  unread: Set<string>;
};

/** Each seller's price for each copy: the lowest, when on several lists. */
function collectAsks(
  lists: ReadonlyMap<string, SaleList>,
  contents: ReadonlyMap<string, readonly SaleEntry[]>,
): Ask[] {
  const asks = new Map<string, Ask>();
  for (const [list, { seller, currency }] of lists) {
    if (!currency) continue;
    for (const { slug, objekt, price } of contents.get(list) ?? []) {
      // Only real tokens can be followed to another wallet.
      if (price === null || !/^\d+$/.test(objekt)) continue;
      const key = `${seller}|${objekt}`;
      const other = asks.get(key);
      // The same pick every scan, so it doesn't look like a price change.
      const isBetter =
        !other ||
        (currency === other.currency
          ? price < other.price
          : currency < other.currency);
      if (isBetter) {
        asks.set(key, { tokenId: objekt, slug, seller, price, currency });
      }
    }
  }
  return [...asks.values()];
}

/** Collections asked for their listings at once, while looking for lists. */
const ASK_BATCH = 20;
/** Most of them in one scan: ~300 finds every list from nothing. */
const MAX_ASKS = 400;
const CONCURRENCY = 4;
/** Give up past this many failed requests, rather than pile on. */
const MAX_FAILURES = 20;
/** Sellers past which a collection's missing listings don't matter. */
const PLENTY = 5;

/**
 * Reads every sale list, given the ones `known` from last time. Lists are
 * found by asking who sells the collections that come up short.
 */
export async function scanSellers({
  market,
  known,
  readList,
  readListings,
  isListed,
}: {
  market: readonly MarketEntry[];
  known: ReadonlyMap<string, SaleList>;
  /** A list's entries; null when it's gone. */
  readList: (list: string) => Promise<SaleEntry[] | null>;
  readListings: (
    slug: string,
  ) => Promise<readonly (SaleList & { list: string })[]>;
  /** Whether a list is in the market at all. */
  isListed: (list: string) => Promise<boolean>;
}): Promise<SellerScan> {
  const lists = new Map(known);
  const contents = new Map<string, SaleEntry[]>();
  let failures = 0;

  const each = async <T>(items: readonly T[], run: (t: T) => Promise<void>) => {
    let next = 0;
    await Promise.all(
      Array.from({ length: Math.min(CONCURRENCY, items.length) }, async () => {
        while (next < items.length && failures <= MAX_FAILURES) {
          const item = items[next++];
          try {
            await run(item);
          } catch {
            failures++;
          }
        }
      }),
    );
    if (failures > MAX_FAILURES) throw new Error("Too many failed requests");
  };
  const gone = new Set<string>();
  const readLists = (slugs: readonly string[]) =>
    each(slugs, async (list) => {
      const entries = await readList(list);
      if (entries) contents.set(list, entries);
      else gone.add(list);
    });

  await readLists([...lists.keys()]);
  const asked = new Set<string>();
  while (asked.size < MAX_ASKS) {
    const tallies = tallyUp(lists, contents);
    const missing = (entry: MarketEntry) =>
      entry.count - (tallies.get(entry.slug)?.objekts.size ?? 0);
    const short = market
      .filter((entry) => missing(entry) > 0 && !asked.has(entry.slug))
      .sort((a, b) => missing(b) - missing(a))
      .slice(0, Math.min(ASK_BATCH, MAX_ASKS - asked.size));
    if (short.length === 0) break;
    const found: string[] = [];
    await each(short, async (entry) => {
      asked.add(entry.slug);
      for (const { list, seller, currency } of await readListings(entry.slug)) {
        if (!list || lists.has(list)) continue;
        lists.set(list, { seller, currency });
        found.push(list);
      }
    });
    await readLists(found);
  }

  // A list no longer in the market (hidden by its seller) still reads fine,
  // but everything on it comes out as more than /market counts. So can one
  // that overlaps it, so ask which is which.
  const counts = new Map(market.map((entry) => [entry.slug, entry.count]));
  const all = tallyUp(lists, contents);
  const isExtra = ({ slug }: SaleEntry) =>
    (all.get(slug)?.objekts.size ?? 0) > (counts.get(slug) ?? 0);
  const suspects = [...contents].filter(([, entries]) =>
    entries.every(isExtra),
  );
  await each(suspects, async ([list]) => {
    if (!(await isListed(list))) gone.add(list);
  });
  const current = new Map([...lists].filter(([list]) => !gone.has(list)));

  const sellers = new Map<string, SellerCheck>();
  const tallies = tallyUp(current, contents);
  for (const { slug, count } of market) {
    const tally = tallies.get(slug);
    if (!tally) continue;
    const n = tally.sellers.size;
    if (tally.objekts.size < count && n < PLENTY) continue;
    const [first] = tally.sellers;
    sellers.set(slug, { sellers: n, sole: n === 1 ? first || null : null });
  }
  return {
    lists: current,
    sellers,
    asks: collectAsks(current, contents),
    listings: [...current].flatMap(([list, { seller, currency }]) =>
      (contents.get(list) ?? []).map((entry) => ({
        ...entry,
        seller,
        currency,
      })),
    ),
    unread: new Set(
      [...current].flatMap(([list, { seller }]) =>
        contents.has(list) ? [] : [seller],
      ),
    ),
  };
}
