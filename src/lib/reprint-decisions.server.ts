// Which objekts are reprints (RS), from our Base indexer. Nothing Cosmo
// publishes says so: a reprint is minted into the original's collection, under
// the next serials. The indexer works it out from the COMO minted along with
// each objekt, by the rule Apollo (teamreflex/cosmo-web) found.
//
// An indexer without the table (the secondary one, or ours before its
// migration) can't tell, so everything reads as an original, as before.

import { and, count, eq, inArray, sql } from "drizzle-orm";
import { indexer } from "@/lib/db/indexer";
import {
  collections,
  objekts,
  reprintDecisions,
} from "@/lib/db/indexer-schema";
import { readIndexer } from "@/lib/owned-objekt-list";

const UNDEFINED_TABLE = "42P01";

export function isMissingTable(error: unknown): boolean {
  for (let e = error; e instanceof Error; e = e.cause) {
    if ((e as { code?: unknown }).code === UNDEFINED_TABLE) return true;
  }
  return false;
}

let warned = false;

function read<T>(
  label: string,
  run: () => Promise<T>,
  untold: () => T,
): Promise<T> {
  return readIndexer(label, async () => {
    try {
      return await run();
    } catch (error) {
      if (!isMissingTable(error)) throw error;
      if (!warned) {
        warned = true;
        console.warn(
          "The indexer has no reprint_decision table: reprints count as originals",
        );
      }
      return untold();
    }
  });
}

/** The token ids of a wallet's reprints. */
export function getOwnedReprints(address: string): Promise<Set<string>> {
  return read(
    "owned reprints",
    async () => {
      const rows = await indexer
        .select({ id: reprintDecisions.tokenId })
        .from(reprintDecisions)
        .innerJoin(objekts, eq(objekts.id, reprintDecisions.tokenId))
        .where(
          and(eq(objekts.owner, address), eq(reprintDecisions.isReprint, true)),
        );
      return new Set(rows.map((row) => row.id));
    },
    () => new Set(),
  );
}

/** Ids per query, well under Postgres's 65,535 parameters. */
const IDS_PER_QUERY = 20_000;

/** Which of these token ids are reprints. */
export function findReprints(ids: Iterable<string>): Promise<Set<string>> {
  const wanted = [...new Set(ids)];
  if (wanted.length === 0) return Promise.resolve(new Set());
  return read(
    "reprints by id",
    async () => {
      const found = new Set<string>();
      for (let i = 0; i < wanted.length; i += IDS_PER_QUERY) {
        const rows = await indexer
          .select({ id: reprintDecisions.tokenId })
          .from(reprintDecisions)
          .where(
            and(
              inArray(
                reprintDecisions.tokenId,
                wanted.slice(i, i + IDS_PER_QUERY),
              ),
              eq(reprintDecisions.isReprint, true),
            ),
          );
        for (const { id } of rows) found.add(id);
      }
      return found;
    },
    () => new Set(),
  );
}

export type ReprintCopies = { total: number; transferable: number };

/** How many reprints each reprinted collection has, by collectionId. */
export function getReprintCopies(): Promise<Map<string, ReprintCopies>> {
  return read(
    "reprint copies",
    async () => {
      const rows = await indexer
        .select({
          collectionId: collections.collectionId,
          total: count(),
          transferable: sql<string>`count(*) filter (where ${objekts.transferable})`,
        })
        .from(reprintDecisions)
        .innerJoin(objekts, eq(objekts.id, reprintDecisions.tokenId))
        .innerJoin(collections, eq(collections.id, objekts.collectionId))
        .where(eq(reprintDecisions.isReprint, true))
        .groupBy(collections.collectionId);
      return new Map(
        rows.map(({ collectionId, total, transferable }) => [
          collectionId,
          { total, transferable: Number(transferable) },
        ]),
      );
    },
    () => new Map(),
  );
}
