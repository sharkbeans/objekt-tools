import { type SQL, sql } from "drizzle-orm";
import { collections } from "@/lib/db/indexer-schema";
import { parseReprintTerm, REPRINT_MARK } from "@/lib/reprint";

/**
 * A search for a reprint's code ("101RS", "101ZRS") as a condition, or null
 * for any other term. The SQL twin of `matchesReprintTerm`; keep them in step.
 */
export function reprintSearchCondition(term: string): SQL | null {
  const wanted = parseReprintTerm(term);
  if (!wanted) return null;
  return sql`(${collections.collectionNo} ilike ${`${wanted.number}${wanted.letter}%`} and (${collections.collectionNo} ~* 'RS' or ${collections.collectionId} ~* ${REPRINT_MARK}))`;
}
