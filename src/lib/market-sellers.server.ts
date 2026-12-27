// Keeps market-sellers.ts's scan of objekt.top: run in the background every
// few hours while pages need it, and saved in Redis so a restart doesn't.

import {
  getJson,
  getListings,
  getResponse,
  getUsdRates,
  type MarketEntry,
  type SellerCheck,
} from "@/lib/inventory-market-api";
import { recordAsks } from "@/lib/market-asks.server";
import {
  parseSaleList,
  type SaleList,
  scanSellers,
} from "@/lib/market-sellers";
import { redis } from "@/lib/redis";
import { findReprints, getReprintCopies } from "@/lib/reprint-decisions.server";
import {
  type Editions,
  editionMarkets,
  type SellerListing,
} from "@/lib/reprint-market";

const TTL_MS = 6 * 60 * 60 * 1000;
/** A failed scan waits this long to be tried again. */
const RETRY_MS = 30 * 60 * 1000;
/** With nothing to show yet, how long a page waits on the scan (~1 min). */
const FIRST_WAIT_MS = 20_000;
const KEY = "inventory-value:market-sellers:v2";
const KEEP_SECONDS = 7 * 24 * 60 * 60;

type SellerIndex = {
  at: number;
  lists: Map<string, SaleList>;
  sellers: ReadonlyMap<string, SellerCheck>;
  /** Reprinted collections' originals and reprints apart, by slug. */
  editions: ReadonlyMap<string, Editions>;
};

type State = {
  index: SellerIndex | null;
  loaded: boolean;
  scan: Promise<void> | null;
  /** The last scan's asks being saved, which pages needn't wait on. */
  recording: Promise<void>;
  failedAt: number;
};

// On globalThis so a dev-server module reload doesn't scan again.
const globalState = globalThis as typeof globalThis & {
  __marketSellersV2?: State;
};
globalState.__marketSellersV2 ??= {
  index: null,
  loaded: false,
  scan: null,
  recording: Promise.resolve(),
  failedAt: 0,
};
const state = globalState.__marketSellersV2;

type Saved = {
  at: number;
  lists: [string, SaleList][];
  sellers: [string, number, (string | null)?][];
  /** Missing from what was saved before reprints were told apart. */
  editions?: [string, Editions][];
};

async function load(): Promise<void> {
  try {
    const text = await redis.get(KEY);
    if (!text) return;
    const saved = JSON.parse(text) as Saved;
    state.index ??= {
      at: saved.at,
      lists: new Map(saved.lists),
      sellers: new Map(
        saved.sellers.map(([slug, sellers, sole = null]) => [
          slug,
          { sellers, sole },
        ]),
      ),
      editions: new Map(saved.editions),
    };
  } catch {
    // Redis is down, or it's unreadable: scan instead.
  }
}

async function save(index: SellerIndex): Promise<void> {
  const saved: Saved = {
    at: index.at,
    lists: [...index.lists],
    sellers: [...index.sellers].map(([slug, { sellers, sole }]) =>
      sole === null ? [slug, sellers] : [slug, sellers, sole],
    ),
    editions: [...index.editions],
  };
  try {
    await redis.set(KEY, JSON.stringify(saved), "EX", KEEP_SECONDS);
  } catch {
    // Redis is down: it's in memory until the next restart.
  }
}

async function readList(list: string) {
  const path = `/lists/${encodeURIComponent(list)}/export`;
  const response = await getResponse(path, "text/csv");
  if (response.status === 404) return null;
  if (!response.ok) {
    throw new Error(`objekt.top ${path} answered ${response.status}`);
  }
  return parseSaleList(list, await response.text());
}

/** Which of the copies on sale are reprints, and so what each edition asks. */
async function readEditions(
  listings: readonly SellerListing[],
): Promise<ReadonlyMap<string, Editions>> {
  try {
    const reprinted = await getReprintCopies();
    if (reprinted.size === 0) return new Map();
    const [reprints, rates] = await Promise.all([
      findReprints(
        listings.flatMap((l) =>
          reprinted.has(l.collectionId) ? [l.objekt] : [],
        ),
      ),
      getUsdRates(),
    ]);
    return editionMarkets(listings, reprinted, reprints, rates);
  } catch (error) {
    console.error("Telling reprints on sale from originals failed:", error);
    return state.index?.editions ?? new Map();
  }
}

async function scan(market: readonly MarketEntry[]): Promise<void> {
  const at = Date.now();
  try {
    const { lists, sellers, asks, listings, unread } = await scanSellers({
      market,
      known: state.index?.lists ?? new Map(),
      readList,
      readListings: getListings,
      isListed: async (list) => {
        const found = await getJson<{
          listType: string;
          discoverable: boolean;
        } | null>(`/lists/${encodeURIComponent(list)}`);
        return found?.listType === "sale" && found.discoverable;
      },
    });
    const lastAt = state.index ? new Date(state.index.at) : null;
    const editions = await readEditions(listings);
    state.index = { at, lists, sellers, editions };
    await save(state.index);
    state.recording = state.recording
      .then(() => recordAsks({ asks, unread, at: new Date(at), lastAt }))
      .catch((error) => {
        console.error("Saving objekt.top's asks failed:", error);
      });
  } catch (error) {
    state.failedAt = Date.now();
    console.error("Reading objekt.top's sellers failed:", error);
  }
}

/** When the sellers on hand were read; 0 before the first scan. */
export const sellersReadAt = () => state.index?.at ?? 0;

async function isDue(): Promise<boolean> {
  if (!state.loaded) {
    await load();
    state.loaded = true;
  }
  return (
    Date.now() - sellersReadAt() > TTL_MS &&
    Date.now() - state.failedAt > RETRY_MS
  );
}

function startScan(market: readonly MarketEntry[]): Promise<void> {
  state.scan ??= scan(market).finally(() => {
    state.scan = null;
  });
  return state.scan;
}

/**
 * Scans if it's time to, whether or not anyone's looking, so the record of
 * asks has no gaps. Resolves once they're saved; false when it wasn't time.
 */
export async function refreshMarketSellers(): Promise<boolean> {
  if (!(await isDue())) return false;
  await startScan(await getJson<MarketEntry[]>("/market"));
  await state.recording;
  return true;
}

/**
 * Who names a price for each collection, up to 6 hours old. A collection
 * missing from it (just listed, say) hasn't been looked up.
 */
export async function getMarketSellers(
  market: readonly MarketEntry[],
): Promise<ReadonlyMap<string, SellerCheck>> {
  if (await isDue()) startScan(market);
  if (!state.index && state.scan) {
    let timer: NodeJS.Timeout | undefined;
    await Promise.race([
      state.scan,
      new Promise((resolve) => {
        timer = setTimeout(resolve, FIRST_WAIT_MS);
      }),
    ]);
    clearTimeout(timer);
  }
  return state.index?.sellers ?? new Map();
}

/** Each reprinted collection's editions, as of the same read. */
export const marketEditions = (): ReadonlyMap<string, Editions> =>
  state.index?.editions ?? new Map();
