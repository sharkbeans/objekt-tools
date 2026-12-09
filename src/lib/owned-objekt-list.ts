import { and, count, eq, inArray, type SQL, sql } from "drizzle-orm";
import { indexer } from "@/lib/db/indexer";
import { collections, objekts } from "@/lib/db/indexer-schema";
import { isIndexerBypassed, markIndexerFailed } from "@/lib/indexer-fallback";
import { buildInventoryConditions } from "@/lib/indexer-owned-objekts";
import {
  OWNED_CHUNK_SIZE,
  OWNED_COPY_SERIAL_ESTIMATED,
  OWNED_COPY_TRANSFERABLE,
  type OwnedCollectionInfo,
  type OwnedCopy,
  type OwnedObjekt,
  type OwnedObjektQuery,
  type OwnedObjektSummary,
  type OwnedSort,
  type TransferableFilter,
} from "@/lib/owned-objekt-params";
import { createServerCache } from "@/lib/server-cache";

// Every objekt a wallet owns, read straight from our Base indexer.
//
// Unlike the reads in indexer-owned-objekts.ts this has no objekt.top
// fallback: that API is down too, and it knows nothing of estimated serials.
// It does share their failure tracking (indexer-fallback.ts), so a recent
// indexer failure fails this fast, and a failure here makes the other reads
// skip the indexer for the same cooldown.

export class IndexerUnavailableError extends Error {
  constructor(label: string, options?: { cause?: unknown }) {
    super(`Indexer read "${label}" is unavailable`, options);
    this.name = "IndexerUnavailableError";
  }
}

/** Runs an indexer read, turning any failure into IndexerUnavailableError. */
export async function readIndexer<T>(
  label: string,
  run: () => Promise<T>,
): Promise<T> {
  if (!process.env.INDEXER_DATABASE_URL || isIndexerBypassed()) {
    throw new IndexerUnavailableError(label);
  }
  try {
    return await run();
  } catch (error) {
    markIndexerFailed(error);
    throw new IndexerUnavailableError(label, { cause: error });
  }
}

// Pages get their own cache, so paging through a big wallet can't evict the
// progress snapshots held in the default one.
const ownedListCache = createServerCache("owned-objekt-list", {
  maxEntries: 400,
  staleRetentionMs: 5 * 60_000,
});
const PAGE_TTL_MS = 60_000;
const SUMMARY_TTL_MS = 2 * 60_000;

export function getOwnedObjektSummary(
  address: string,
): Promise<OwnedObjektSummary> {
  return ownedListCache.getCachedStaleWhileRevalidate(
    `summary:v1:${address}`,
    SUMMARY_TTL_MS,
    () => loadOwnedObjektSummary(address),
  );
}

export function getOwnedObjektPage(
  address: string,
  query: OwnedObjektQuery,
): Promise<OwnedObjekt[]> {
  return ownedListCache.getCached(
    `page:v1:${address}:${cacheKey(query)}`,
    PAGE_TTL_MS,
    () => loadOwnedObjektPage(address, query),
  );
}

export function getOwnedObjektCount(
  address: string,
  query: OwnedObjektQuery,
): Promise<number> {
  return ownedListCache.getCached(
    `count:v1:${address}:${cacheKey({ ...query, page: 1, limit: 0 })}`,
    PAGE_TTL_MS,
    () => countOwnedObjekts(address, query),
  );
}

export type OwnedObjektChunk = {
  collections: OwnedCollectionInfo[];
  copies: OwnedCopy[];
  nextCursor: string | null;
};

/**
 * The next OWNED_CHUNK_SIZE objekts a wallet owns, newest first, after the
 * objekt id `cursor` (from the start when null). Not cached: a chunk is
 * megabytes, and the browser keeps the wallet once it has it.
 *
 * Copies are read bare and their collections once each in a second query,
 * so a collection held 500 times is sent once.
 */
export function getOwnedObjektChunk(
  address: string,
  cursor: string | null,
): Promise<OwnedObjektChunk> {
  return readIndexer("owned objekt chunk", async () => {
    const conditions: SQL[] = [eq(objekts.owner, address)];
    if (cursor !== null) {
      // Token ids count up, so (length, text) orders them as numbers.
      conditions.push(
        sql`(length(${objekts.id}), ${objekts.id}) < (length(${cursor}::text), ${cursor}::text)`,
      );
    }
    const rows = await indexer
      .select({
        id: objekts.id,
        collectionUuid: objekts.collectionId,
        serial: objekts.serial,
        serialEstimated: objekts.serialEstimated,
        transferable: objekts.transferable,
      })
      .from(objekts)
      .where(and(...conditions))
      .orderBy(sql`length(${objekts.id}) desc`, sql`${objekts.id} desc`)
      .limit(OWNED_CHUNK_SIZE + 1);

    const hasMore = rows.length > OWNED_CHUNK_SIZE;
    const chunk = hasMore ? rows.slice(0, OWNED_CHUNK_SIZE) : rows;
    const nextCursor = hasMore ? (chunk.at(-1)?.id ?? null) : null;

    const uuids = [
      ...new Set(
        chunk.flatMap((row) =>
          row.collectionUuid ? [row.collectionUuid] : [],
        ),
      ),
    ];
    const collectionRows = uuids.length
      ? await indexer
          .select({
            uuid: collections.id,
            collectionId: collections.collectionId,
            artist: collections.artist,
            member: collections.member,
            season: collections.season,
            collectionNo: collections.collectionNo,
            class: collections.class,
            onOffline: collections.onOffline,
            thumbnailImage: collections.thumbnailImage,
            frontImage: collections.frontImage,
            backImage: collections.backImage,
            accentColor: collections.accentColor,
          })
          .from(collections)
          .where(inArray(collections.id, uuids))
      : [];

    const indexOf = new Map<string, number>();
    const infos: OwnedCollectionInfo[] = collectionRows.map(
      ({ uuid, ...info }, index) => {
        indexOf.set(uuid, index);
        return info;
      },
    );
    // An objekt whose collection the indexer doesn't have yet is left out,
    // as the paged list's join leaves it out.
    const copies: OwnedCopy[] = [];
    for (const row of chunk) {
      const index = row.collectionUuid
        ? indexOf.get(row.collectionUuid)
        : undefined;
      if (index === undefined) continue;
      copies.push([
        row.id,
        index,
        row.serial,
        (row.transferable ? OWNED_COPY_TRANSFERABLE : 0) |
          (row.serialEstimated ? OWNED_COPY_SERIAL_ESTIMATED : 0),
      ]);
    }

    return { collections: infos, copies, nextCursor };
  });
}

function loadOwnedObjektSummary(address: string): Promise<OwnedObjektSummary> {
  return readIndexer("owned objekt summary", async () => {
    // Only the objekt table: (owner, collection_id) covers it.
    const [row] = await indexer
      .select({
        total: count(),
        transferable: sql<number>`count(*) filter (where ${objekts.transferable})`,
        collections: sql<number>`count(distinct ${objekts.collectionId})`,
        estimatedSerials: sql<number>`count(*) filter (where ${objekts.serialEstimated})`,
      })
      .from(objekts)
      .where(eq(objekts.owner, address));

    return {
      total: Number(row?.total ?? 0),
      transferable: Number(row?.transferable ?? 0),
      collections: Number(row?.collections ?? 0),
      estimatedSerials: Number(row?.estimatedSerials ?? 0),
    };
  });
}

function loadOwnedObjektPage(
  address: string,
  query: OwnedObjektQuery,
): Promise<OwnedObjekt[]> {
  return readIndexer("owned objekt page", async () => {
    const rows = await indexer
      .select({
        objektId: objekts.id,
        collectionId: collections.collectionId,
        artist: collections.artist,
        member: collections.member,
        season: collections.season,
        collectionNo: collections.collectionNo,
        class: collections.class,
        onOffline: collections.onOffline,
        thumbnailImage: collections.thumbnailImage,
        frontImage: collections.frontImage,
        backImage: collections.backImage,
        accentColor: collections.accentColor,
        serial: objekts.serial,
        serialEstimated: objekts.serialEstimated,
        transferable: objekts.transferable,
      })
      .from(objekts)
      .innerJoin(collections, eq(objekts.collectionId, collections.id))
      .where(and(...ownedConditions(address, query)))
      .orderBy(...orderFor(query.sort))
      .limit(query.limit)
      .offset((query.page - 1) * query.limit);

    return rows;
  });
}

function countOwnedObjekts(
  address: string,
  query: OwnedObjektQuery,
): Promise<number> {
  return readIndexer("owned objekt count", async () => {
    const [row] = await indexer
      .select({ value: count() })
      .from(objekts)
      .innerJoin(collections, eq(objekts.collectionId, collections.id))
      .where(and(...ownedConditions(address, query)));
    return Number(row?.value ?? 0);
  });
}

function ownedConditions(address: string, query: OwnedObjektQuery): SQL[] {
  return buildInventoryConditions(address, query.filters, {
    transferable: transferableCondition(query.transferable),
  });
}

function transferableCondition(filter: TransferableFilter): boolean | null {
  if (filter === "yes") return true;
  if (filter === "no") return false;
  return null;
}

/**
 * seasonRank() in owned-objekt-params.ts, as SQL: tripleS/ARTMS seasons by
 * number then initial, idntt's by year then Spring → Winter, with a Winter
 * counted in the year before its number. Keep the two in step.
 */
export const seasonRankSql = sql<number>`(case
  when ${collections.season} ~* '^(spring|summer|autumn|winter)[0-9]{2}$' then
    (right(${collections.season}, 2)::int
      - case when lower(${collections.season}) like 'winter%' then 1 else 0 end) * 100
    + case lower(left(${collections.season}, 2))
        when 'sp' then 1 when 'su' then 2 when 'au' then 3 else 4 end
  when ${collections.season} ~ '^[A-Za-z]+[0-9]{2}$' then
    right(${collections.season}, 2)::int * 100
    + ascii(lower(left(${collections.season}, 1))) - 96
  else 0
end)`;

// A serial of 0 with serial_estimated is "unknown": sort it after every
// known serial whichever way serials are sorted.
const unknownSerialLast = sql`(${objekts.serialEstimated} and ${objekts.serial} <= 0)`;

function orderFor(sort: OwnedSort): SQL[] {
  // objekt id last, so rows with equal keys keep one order across pages.
  const tail = [sql`${objekts.id}`];
  switch (sort) {
    // Token ids are decimal strings that count up with each mint, so length
    // then text order is numeric order without a cast per row.
    case "newest":
      return [sql`length(${objekts.id}) desc`, sql`${objekts.id} desc`];
    case "oldest":
      return [sql`length(${objekts.id}) asc`, sql`${objekts.id} asc`];
    case "season_asc":
      return [
        sql`${seasonRankSql} asc`,
        sql`${collections.collectionNo} asc`,
        sql`${objekts.serial} asc`,
        ...tail,
      ];
    case "serial_asc":
      return [
        sql`${unknownSerialLast} asc`,
        sql`${objekts.serial} asc`,
        sql`${seasonRankSql} desc`,
        sql`${collections.collectionNo} asc`,
        ...tail,
      ];
    case "serial_desc":
      return [
        sql`${unknownSerialLast} asc`,
        sql`${objekts.serial} desc`,
        sql`${seasonRankSql} desc`,
        sql`${collections.collectionNo} asc`,
        ...tail,
      ];
    case "member":
      return [
        sql`${collections.artist} asc`,
        sql`${collections.member} asc`,
        sql`${seasonRankSql} desc`,
        sql`${collections.collectionNo} asc`,
        sql`${objekts.serial} asc`,
        ...tail,
      ];
    case "season_desc":
      return [
        sql`${seasonRankSql} desc`,
        sql`${collections.collectionNo} asc`,
        sql`${objekts.serial} asc`,
        ...tail,
      ];
  }
}

function cacheKey(query: OwnedObjektQuery): string {
  const { filters } = query;
  return JSON.stringify([
    filters.query?.trim().toLowerCase() ?? "",
    [...(filters.artist ?? [])].sort(),
    [...(filters.member ?? [])].sort(),
    [...(filters.season ?? [])].sort(),
    [...(filters.class ?? [])].sort(),
    [...(filters.onOffline ?? [])].sort(),
    query.transferable,
    query.sort,
    query.page,
    query.limit,
  ]);
}
