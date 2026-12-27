import { type Edition, getCollectionEdition } from "@/lib/edition";
import { collectionCode, isReprint, slotNumber } from "@/lib/reprint";

type SlotCard = {
  collectionNo: string;
  collectionId?: string;
  ownedCount: number;
};

/** One grid position: a number, and every card that can fill it. */
export type GridSlot<T> = {
  /** The original where the slot has one — what a hunt asks for. */
  collection: T;
  /** The card to draw: the original, unless only the reprint is owned. */
  shown: T;
  /** Original first, then its reprint. */
  variants: T[];
  /** Copies of any of them. */
  ownedCount: number;
};

/**
 * A slot takes the original FCO or its reprint, and Cosmo lets one grid mix
 * them, so everything about a grid is counted per slot and never per card.
 * Slots keep the order their first card came in.
 */
export function foldGridSlots<T extends SlotCard>(
  firsts: readonly T[],
): GridSlot<T>[] {
  const byNumber = new Map<string, T[]>();
  for (const card of firsts) {
    const number = slotNumber(card.collectionNo);
    const group = byNumber.get(number);
    if (group) group.push(card);
    else byNumber.set(number, [card]);
  }
  return [...byNumber.values()].map((group) => {
    const variants = [
      ...group.filter((c) => !isReprint(c)),
      ...group.filter((c) => isReprint(c)),
    ];
    return {
      collection: variants[0],
      shown: variants.find((c) => c.ownedCount > 0) ?? variants[0],
      variants,
      ownedCount: variants.reduce((sum, c) => sum + c.ownedCount, 0),
    };
  });
}

// Copies consumed by past grids stay in the wallet (grid-locked, not
// burned), so usable copies of an FCO = ownedCount - gridded. The number of
// full sets currently griddable is the scarcest FCO's usable count.
//
// `gridded` counts original and RS rewards together: whichever cards a grid
// used, it took one from every slot.
export function computeGriddable(firsts: SlotCard[], gridded: number): number {
  const slots = foldGridSlots(firsts);
  if (slots.length === 0) return 0;
  return Math.max(0, Math.min(...slots.map((s) => s.ownedCount - gridded)));
}

/**
 * How many of the craftable grids would pay out an RS Special, because there
 * are not enough originals left to fill every slot of them.
 *
 * Past RS grids may have used up originals too, and nothing records which
 * cards went in. They are taken to have used reprints first, which is certain
 * whenever no RS grid has been made yet.
 */
export function computeReprintGriddable(
  firsts: SlotCard[],
  specials: (Omit<SlotCard, "ownedCount"> & { gridMintCount: number })[],
): number {
  const minted = (reprint: boolean) =>
    specials
      .filter((c) => isReprint(c) === reprint)
      .reduce((sum, c) => sum + c.gridMintCount, 0);
  const originalGrids = minted(false);
  const reprintGrids = minted(true);
  const griddable = computeGriddable(firsts, originalGrids + reprintGrids);
  if (griddable === 0) return 0;

  const allOriginal = Math.min(
    ...foldGridSlots(firsts).map(({ variants }) => {
      const owned = (reprint: boolean) =>
        variants
          .filter((c) => isReprint(c) === reprint)
          .reduce((sum, c) => sum + c.ownedCount, 0);
      const spentOnReprintGrids = Math.max(0, reprintGrids - owned(true));
      return owned(false) - originalGrids - spentOnReprintGrids;
    }),
  );
  return griddable - Math.max(0, Math.min(griddable, allOriginal));
}

export type HuntRow<T> = {
  collection: T;
  /** Copies not already spent on past grids, original and RS together. */
  usable: number;
  /** Copies still missing for the next grid. */
  needed: number;
};

/**
 * What each FCO slot still needs for the *next* grid past however many are
 * already griddable — so this works whether nothing has been gridded yet or
 * the user is stacking up for another grid on top of ones they can already
 * craft. The grid dialog's rows, and the wants of a saved hunt.
 */
export function computeHuntRows<T extends SlotCard>(
  firsts: T[],
  gridded: number,
): HuntRow<T>[] {
  const target = computeGriddable(firsts, gridded) + 1;
  return foldGridSlots(firsts).map(({ collection, ownedCount }) => {
    const usable = ownedCount - gridded;
    return { collection, usable, needed: Math.max(0, target - usable) };
  });
}

// 3x3 grid slots (row/col, 1-indexed), skipping the center cell reserved for
// the reward SCO. Editions 1-2 use all 8 outer cells; edition 3 uses only
// the 4 orthogonal (diamond) cells and leaves the corners empty.
export const FULL_GRID_SLOTS = [
  [1, 1],
  [1, 2],
  [1, 3],
  [2, 1],
  [2, 3],
  [3, 1],
  [3, 2],
  [3, 3],
] as const;

export const DIAMOND_GRID_SLOTS = [
  [1, 2],
  [2, 1],
  [2, 3],
  [3, 2],
] as const;

export function getGridSlots(edition: number) {
  return edition === 3 ? DIAMOND_GRID_SLOTS : FULL_GRID_SLOTS;
}

// FCO collectionNo carries a trailing A/Z variant letter (e.g. "101Z") that's
// meaningless to a user picking a slot — strip it for display. A reprint reads
// "101 RS".
export function formatSlotSerial(card: {
  collectionNo: string;
  collectionId?: string;
}): string {
  return collectionCode(card).replace(/RS$/, " RS");
}

type OfferableInput = {
  collectionId: string;
  collectionNo: string;
  class: string;
  season: string;
  onOffline: string;
  artist?: string | null;
  ownedCount: number;
  transferableCount: number;
  gridMintCount: number;
};

export type OfferableDupe<T> = { collection: T; offerable: number };

// Map key for FCOs that belong to no grid at all (collectionNo outside the
// 101-120 range, or an artist with no edition concept).
const NO_EDITION = 0;

/**
 * How many copies of each FCO in a season are genuinely spare — i.e. safe to
 * offer as trade haves.
 *
 * The reserve is *not* a flat "keep one of each". It's the number of grids
 * you could still craft, held back from every slot card of that edition:
 * craft 0 grids (a slot is missing) and nothing is reserved; craft 2 and two
 * copies of each are. And because a spare 1st-edition FCO is only spare
 * relative to the *1st-edition* grid, each edition is bucketed and scored
 * against its own slots.
 *
 * `activeEdition` is the grid the caller is building a list *for*. Its slots
 * keep a floor of one copy each even when no grid is craftable yet — giving
 * away the pieces of the grid you're actively chasing is never what the user
 * meant. Every other edition is scored on the grid math alone, which is what
 * frees up e.g. spare 1st-edition FCOs to pay for a 2nd-edition grid.
 */
export function computeOfferableDupes<T extends OfferableInput>(
  seasonCollections: T[],
  activeEdition?: Edition,
): OfferableDupe<T>[] {
  const byEdition = new Map<number, T[]>();
  for (const c of seasonCollections) {
    const edition =
      getCollectionEdition({
        artist: c.artist,
        class: c.class,
        onOffline: c.onOffline,
        collectionNo: c.collectionNo,
        season: c.season,
      }) ?? NO_EDITION;
    const group = byEdition.get(edition);
    if (group) group.push(c);
    else byEdition.set(edition, [c]);
  }

  const offerable: OfferableDupe<T>[] = [];

  for (const [edition, group] of byEdition) {
    const firsts = group.filter((c) => c.class === "First");
    if (firsts.length === 0) continue;

    // No grid ever consumes these, so there's no grid-based reserve to
    // derive — fall back to the plain reading of "duplicate": keep one.
    if (edition === NO_EDITION) {
      for (const c of firsts) {
        offerable.push({
          collection: c,
          offerable: Math.max(
            0,
            Math.min(c.transferableCount, c.ownedCount - 1),
          ),
        });
      }
      continue;
    }

    // Same derivation as the grid board: the edition's reward SCOs carry the
    // mint count that stands in for "how many times this grid was redeemed".
    const gridded = group
      .filter((c) => c.class === "Special")
      .reduce((sum, c) => sum + c.gridMintCount, 0);
    const griddable = computeGriddable(firsts, gridded);
    const reserve =
      edition === activeEdition ? Math.max(1, griddable) : griddable;

    for (const slot of foldGridSlots(firsts)) {
      // Shared by the slot's cards, so an original and its reprint are never
      // both offered when only one of them is spare. Reprints go first:
      // keeping the originals keeps an all-original grid possible.
      let spare = Math.max(0, slot.ownedCount - gridded) - reserve;
      const rows = [...slot.variants].reverse().map((c) => {
        // `min` against transferableCount holds back the *non*-transferable
        // copies first to satisfy the reserve — they can't be traded anyway,
        // so spending them on the reserve frees up more tradeable ones.
        const count = Math.max(0, Math.min(c.transferableCount, spare));
        spare -= count;
        return { collection: c, offerable: count };
      });
      offerable.push(...rows.reverse());
    }
  }

  return offerable.filter((row) => row.offerable > 0);
}

function byCollectionNo(
  a: { collectionNo: string },
  b: { collectionNo: string },
) {
  return a.collectionNo.localeCompare(b.collectionNo, undefined, {
    numeric: true,
  });
}

/**
 * One edition's board out of a season: its FCOs and reward SCOs in slot
 * order, and how many times it has been gridded (the reward mints). The same
 * grouping the grid section does before handing a board to the dialog.
 */
export function editionBoard<T extends OfferableInput>(
  seasonCollections: T[],
  edition: Edition,
): { firsts: T[]; specials: T[]; gridded: number } {
  const firsts: T[] = [];
  const specials: T[] = [];
  for (const c of seasonCollections) {
    const cEdition = getCollectionEdition({
      artist: c.artist,
      class: c.class,
      onOffline: c.onOffline,
      collectionNo: c.collectionNo,
      season: c.season,
    });
    if (cEdition !== edition) continue;
    if (c.class === "First") firsts.push(c);
    else if (c.class === "Special") specials.push(c);
  }
  firsts.sort(byCollectionNo);
  specials.sort(byCollectionNo);
  const gridded = specials.reduce((sum, c) => sum + c.gridMintCount, 0);
  return { firsts, specials, gridded };
}

export interface SavedHuntChoice {
  mode: "wtb" | "wtt";
  /** collectionIds deselected from the missing slots. */
  skipped: readonly string[];
  /** collectionIds of dupes opted into offering. */
  offers: readonly string[];
}

/**
 * A saved hunt's current wants and offers, from live ownership.
 *
 * Wants are recomputed rather than stored: every slot still missing for the
 * next grid, minus the ones the user deselected — so a hunt shrinks as the
 * user collects. Offers are the ticked dupes that are *still* spare (a dupe
 * traded away or spent on a grid drops out), never in Buy mode, and never one
 * the same hunt is asking for, exactly as the grid dialog builds them.
 */
export function computeSavedHunt<T extends OfferableInput>(
  seasonCollections: T[],
  edition: Edition,
  choice: SavedHuntChoice,
): { wants: T[]; offers: T[] } {
  const { firsts, gridded } = editionBoard(seasonCollections, edition);
  const skipped = new Set(choice.skipped);
  const wants = computeHuntRows(firsts, gridded)
    .filter(
      (row) => row.needed > 0 && !skipped.has(row.collection.collectionId),
    )
    .map((row) => row.collection);
  if (choice.mode !== "wtt") return { wants, offers: [] };
  const wanted = new Set(wants.map((c) => c.collectionId));
  const ticked = new Set(choice.offers);
  const offers = computeOfferableDupes(seasonCollections, edition)
    .map((dupe) => dupe.collection)
    .filter((c) => ticked.has(c.collectionId) && !wanted.has(c.collectionId));
  return { wants, offers };
}
