import type { SQL } from "drizzle-orm";
import { and, desc, eq, ilike, inArray, or } from "drizzle-orm";
import { type NextRequest, NextResponse } from "next/server";
import { mirror } from "@/lib/db/indexer-mirror";
import { collections } from "@/lib/db/indexer-schema";
import { resolveObjektMemberAlias } from "@/lib/objekt-search";
import { reprintSearchCondition } from "@/lib/reprint-sql";
import { createServerCache } from "@/lib/server-cache";

export const dynamic = "force-dynamic";

// Card artwork looks up one objekt per request, so a single /match session can
// write hundreds of keys in minutes. Its own budget keeps that churn from
// evicting progress and trade-list entries in the default cache, where a miss
// costs far more than re-reading a row or two of the collection mirror.
const searchCache = createServerCache("objekts-search", { maxEntries: 500 });

function toIndexerArtist(artist: string) {
  return artist === "tripleS" ? "triples" : artist;
}

function normalizeCacheKey(params: URLSearchParams) {
  const normalized = new URLSearchParams();
  for (const key of [...new Set(params.keys())].sort()) {
    for (const value of params.getAll(key).sort()) {
      normalized.append(key, value);
    }
  }
  return normalized.toString();
}

export async function GET(request: NextRequest) {
  const params = request.nextUrl.searchParams;
  const q = params.get("q") || "";
  if (q && q.length > 200) {
    return NextResponse.json(
      { error: "Search query too long" },
      { status: 400 },
    );
  }

  const artists = params.getAll("artist");
  const members = params.getAll("member");
  const seasons = params.getAll("season");
  const classes = params.getAll("class");
  const onOffline = params.getAll("on_offline");
  const collectionIds = params.getAll("collection_id");

  const maxFilterItems = 20;
  if (
    artists.length > maxFilterItems ||
    members.length > maxFilterItems ||
    seasons.length > maxFilterItems ||
    classes.length > maxFilterItems
  ) {
    return NextResponse.json(
      { error: "Too many filter values" },
      { status: 400 },
    );
  }
  if (collectionIds.length > 100) {
    return NextResponse.json(
      { error: "Too many collection ids" },
      { status: 400 },
    );
  }

  const conditions: SQL[] = [];

  if (q.trim()) {
    const pattern = `%${q}%`;
    const memberAlias = resolveObjektMemberAlias(q);
    conditions.push(
      reprintSearchCondition(q) ??
        (or(
          ilike(collections.member, pattern),
          ...(memberAlias ? [eq(collections.member, memberAlias)] : []),
          ilike(collections.collectionId, pattern),
          ilike(collections.season, pattern),
          ilike(collections.collectionNo, pattern),
        ) as SQL),
    );
  }

  const hasFilters =
    artists.length ||
    members.length ||
    seasons.length ||
    classes.length ||
    onOffline.length ||
    collectionIds.length;

  if (!q.trim() && !hasFilters) {
    return NextResponse.json({ results: [] });
  }

  if (collectionIds.length) {
    conditions.push(inArray(collections.collectionId, collectionIds));
  }
  if (artists.length) {
    conditions.push(inArray(collections.artist, artists.map(toIndexerArtist)));
  }
  if (members.length) conditions.push(inArray(collections.member, members));
  if (seasons.length) conditions.push(inArray(collections.season, seasons));
  if (classes.length) conditions.push(inArray(collections.class, classes));
  if (
    onOffline.length === 1 &&
    (onOffline[0] === "online" || onOffline[0] === "offline")
  ) {
    conditions.push(eq(collections.onOffline, onOffline[0]));
  }

  const rows = await searchCache.getCached(
    `objekts:search:v3:${normalizeCacheKey(params)}`,
    5 * 60_000,
    () =>
      mirror
        .select({
          collectionId: collections.collectionId,
          artist: collections.artist,
          member: collections.member,
          collectionNo: collections.collectionNo,
          season: collections.season,
          class: collections.class,
          frontImage: collections.frontImage,
          thumbnailImage: collections.thumbnailImage,
        })
        .from(collections)
        .where(conditions.length > 0 ? and(...conditions) : undefined)
        .orderBy(desc(collections.createdAt))
        .limit(200),
  );

  return NextResponse.json(
    { results: rows },
    {
      headers: {
        "Cache-Control": "public, max-age=300, stale-while-revalidate=600",
      },
    },
  );
}
