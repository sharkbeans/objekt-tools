import { collectionCode, variantLetter } from "@/lib/reprint";

/**
 * A/Z dedup: collectionNo like "101A" and "101Z" are the same physical card
 * issued in two forms (A is the offline/physical twin, Z the online one).
 * Progress counts them once.
 *
 * Every count derived from a group must be an OR/sum across all its variants,
 * never a value read off the representative alone. Owning either twin means
 * owning the card, so ownership, tradability, and serials all fold together;
 * the representative only supplies catalog identity (images, collectionNo,
 * and the season/class/onOffline a rollup buckets by). Reading ownership off
 * the representative while counting the whole catalog as deduped totals is
 * what once let a wallet report 535/500.
 *
 * A reprint ("101RS") is a card of its own, never a twin of the original.
 */

type AzVariant = {
  collectionNo: string;
  season: string;
  collectionId?: string;
};

export type AzGroup<T> = {
  /** Supplies catalog identity only — never counts. */
  representative: T;
  /** Every row in the group, representative included. */
  variants: T[];
};

function azGroupKey(collection: AzVariant): string {
  return `${collection.season}::${collectionCode(collection).toUpperCase()}`;
}

// Which row stands for the group: no letter, then Z, then A.
const PREFERENCE = ["", "z", "a"];

export function groupAzVariants<T extends AzVariant>(
  rows: readonly T[],
): AzGroup<T>[] {
  const groups = new Map<string, T[]>();
  for (const row of rows) {
    const key = azGroupKey(row);
    const group = groups.get(key);
    if (group) group.push(row);
    else groups.set(key, [row]);
  }

  const rank = (row: T) => PREFERENCE.indexOf(variantLetter(row.collectionNo));
  return [...groups.values()].map((group) => {
    // Every row is kept, even two with the same letter: dropping one would
    // drop the copies owned of it.
    const variants = [...group].sort((a, b) => rank(a) - rank(b));
    return { representative: variants[0], variants };
  });
}
