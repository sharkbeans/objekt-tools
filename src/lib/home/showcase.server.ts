import { and, eq, ilike, inArray, max, or, sql } from "drizzle-orm";
import { mirror } from "@/lib/db/indexer-mirror";
import { collections } from "@/lib/db/indexer-schema";
import { priceCollections } from "@/lib/inventory-value";
import { getCached } from "@/lib/server-cache";
import {
  pickShowcase,
  SHOWCASE_ARTISTS,
  SHOWCASE_CLASSES,
  type Showcase,
  showcaseDay,
} from "./showcase";

// How many of each artist's newest seasons to consider. A brand-new season
// often has only a few members' grids out, so the grid may fall back a
// season or two; the trade's two sides mix all of them.
const SEASONS_TO_SCAN = 3;
const CACHE_TTL_MS = 30 * 60_000;

const artistKey = sql<string>`lower(${collections.artist})`;

// Online prints only; offline (A) ones never grid.
const showcaseCards = and(
  inArray(artistKey, [...SHOWCASE_ARTISTS]),
  inArray(collections.class, SHOWCASE_CLASSES),
  ilike(collections.collectionNo, "%Z"),
);

async function loadShowcase(day: number): Promise<Showcase | null> {
  const seasons = await mirror
    .select({
      artist: artistKey,
      season: collections.season,
      latest: max(collections.createdAt),
    })
    .from(collections)
    .where(showcaseCards)
    .groupBy(artistKey, collections.season);

  // Each artist's newest few seasons. Season names repeat across artists
  // (tripleS and ARTMS both have an Atom02), so they're kept per artist.
  const recent = SHOWCASE_ARTISTS.map((artist) => ({
    artist,
    seasons: seasons
      .filter((s) => s.artist === artist)
      .sort((a, b) => (b.latest?.getTime() ?? 0) - (a.latest?.getTime() ?? 0))
      .slice(0, SEASONS_TO_SCAN)
      .map((s) => s.season),
  })).filter((r) => r.seasons.length > 0);
  if (!recent.some((r) => r.artist === "triples")) return null;

  const rows = await mirror
    .select({
      id: collections.id,
      collectionId: collections.collectionId,
      artist: artistKey,
      season: collections.season,
      member: collections.member,
      collectionNo: collections.collectionNo,
      class: collections.class,
      thumbnailImage: collections.thumbnailImage,
      createdAt: collections.createdAt,
    })
    .from(collections)
    .where(
      and(
        showcaseCards,
        or(
          ...recent.map(({ artist, seasons }) =>
            and(eq(artistKey, artist), inArray(collections.season, seasons)),
          ),
        ),
      ),
    );
  const showcase = pickShowcase(rows, day);
  if (!showcase) return null;
  return { ...showcase, grid: await withPrices(showcase.grid, rows) };
}

/**
 * The grid's cards priced from the market, for the value the panel counts
 * up. The market is someone else's API: if it's down, the board still
 * shows, just without a value.
 */
async function withPrices(
  grid: Showcase["grid"],
  rows: readonly { id: string; collectionId: string }[],
): Promise<Showcase["grid"]> {
  const collectionIdById = new Map(rows.map((r) => [r.id, r.collectionId]));
  const cards = [...grid.firsts, ...grid.rewards];
  try {
    const prices = await priceCollections(
      cards.flatMap((c) => collectionIdById.get(c.id) ?? []),
    );
    const pricesUsd: Record<string, number> = {};
    for (const card of cards) {
      const price = prices.get(collectionIdById.get(card.id) ?? "");
      if (price !== undefined) pricesUsd[card.id] = price;
    }
    return { ...grid, pricesUsd };
  } catch (error) {
    console.warn("Failed to price the home showcase grid", error);
    return grid;
  }
}

/** Today's home-page showcase, cached per Seoul day. */
export function getShowcase(now = Date.now()): Promise<Showcase | null> {
  const day = showcaseDay(now);
  return getCached(`home:showcase:v7:${day}`, CACHE_TTL_MS, () =>
    loadShowcase(day),
  );
}
