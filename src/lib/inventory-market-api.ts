// Requests to objekt.top's public API for the inventory value pages.

const API = "https://objekt.top/api/v1";
const USER_AGENT = "objekt.my (+https://objekt.my; inventory value)";

export async function getResponse(
  path: string,
  accept = "application/json",
): Promise<Response> {
  return fetch(`${API}${path}`, {
    headers: { "User-Agent": USER_AGENT, Accept: accept },
    signal: AbortSignal.timeout(60_000),
    cache: "no-store",
  });
}

export async function getJson<T>(path: string): Promise<T> {
  const response = await getResponse(path);
  if (!response.ok) {
    throw new Error(`objekt.top ${path} answered ${response.status}`);
  }
  return (await response.json()) as T;
}

export type MarketEntry = {
  slug: string;
  /** Listings, including ones with no price. */
  count: number;
  /** The lowest ask, in USD. */
  minPrice: number | null;
  hasQyop: boolean;
  listedAt: number;
};

/** Who names a price for a collection; `sole` is the seller when only one. */
export type SellerCheck = { sellers: number; sole: string | null };

export type MarketListing = {
  /** The copy's token id; null when it's a collection that's listed. */
  objekt: string | null;
  list: string;
  seller: string;
  /** The list's currency, which its prices are in. */
  currency: string | null;
  priced: boolean;
};

/** A collection's cheapest 100 listings (priced ones come first). */
export async function getListings(slug: string): Promise<MarketListing[]> {
  const { items } = await getJson<{
    items: {
      usdPrice: number | null;
      isQyop: boolean;
      currency: string | null;
      objektId?: string | null;
      list?: {
        slug?: string | null;
        profile?: { address?: string | null } | null;
      } | null;
    }[];
  }>(
    `/market/${encodeURIComponent(slug)}/listings?sortBy=price&sortDir=asc&limit=100`,
  );
  return items.map((i) => ({
    objekt: i.objektId ?? null,
    list: i.list?.slug ?? "",
    // Listings that can't be told apart count as one seller's.
    seller: i.list?.profile?.address?.toLowerCase() ?? i.list?.slug ?? "",
    currency: i.currency,
    priced: i.usdPrice !== null && !i.isQyop,
  }));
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
