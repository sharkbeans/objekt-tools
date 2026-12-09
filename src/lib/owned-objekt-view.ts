import {
  type InventoryFilters,
  inventoryFilterMatcher,
} from "@/lib/inventory-filter-match";
import {
  type OwnedObjekt,
  type OwnedSort,
  seasonRank,
  type TransferableFilter,
} from "@/lib/owned-objekt-params";

// The Objekts tab's filters and sorts, run in the browser over the whole
// wallet. The sorts mirror orderFor() in owned-objekt-list.ts, which the
// paged API still uses; keep the two in step.

export function filterOwnedObjekts(
  objekts: readonly OwnedObjekt[],
  filters: InventoryFilters,
  transferable: TransferableFilter,
): OwnedObjekt[] {
  const matches = inventoryFilterMatcher(filters);
  return objekts.filter(
    (objekt) =>
      (transferable === "all" ||
        objekt.transferable === (transferable === "yes")) &&
      matches(objekt),
  );
}

export function sortOwnedObjekts(
  objekts: readonly OwnedObjekt[],
  sort: OwnedSort,
): OwnedObjekt[] {
  // A season's rank is a couple of regexes: work it out once per season.
  const ranks = new Map<string, number>();
  const rank = (objekt: OwnedObjekt) => {
    let value = ranks.get(objekt.season);
    if (value === undefined) {
      value = seasonRank(objekt.season);
      ranks.set(objekt.season, value);
    }
    return value;
  };
  return [...objekts].sort(comparatorFor(sort, rank));
}

type Compare = (a: OwnedObjekt, b: OwnedObjekt) => number;

function comparatorFor(
  sort: OwnedSort,
  rank: (objekt: OwnedObjekt) => number,
): Compare {
  const newestSeasonFirst: Compare = (a, b) => rank(b) - rank(a);
  switch (sort) {
    case "newest":
      return (a, b) => mintOrder(b, a);
    case "oldest":
      return mintOrder;
    case "season_desc":
      return (a, b) =>
        newestSeasonFirst(a, b) ||
        compareText(a.collectionNo, b.collectionNo) ||
        a.serial - b.serial ||
        mintOrder(a, b);
    case "season_asc":
      return (a, b) =>
        rank(a) - rank(b) ||
        compareText(a.collectionNo, b.collectionNo) ||
        a.serial - b.serial ||
        mintOrder(a, b);
    case "serial_asc":
      return (a, b) =>
        unknownSerial(a) - unknownSerial(b) ||
        a.serial - b.serial ||
        newestSeasonFirst(a, b) ||
        compareText(a.collectionNo, b.collectionNo) ||
        mintOrder(a, b);
    case "serial_desc":
      return (a, b) =>
        unknownSerial(a) - unknownSerial(b) ||
        b.serial - a.serial ||
        newestSeasonFirst(a, b) ||
        compareText(a.collectionNo, b.collectionNo) ||
        mintOrder(a, b);
    case "member":
      return (a, b) =>
        compareText(a.artist, b.artist) ||
        compareText(a.member, b.member) ||
        newestSeasonFirst(a, b) ||
        compareText(a.collectionNo, b.collectionNo) ||
        a.serial - b.serial ||
        mintOrder(a, b);
  }
}

/** Token ids are decimal strings that count up: length, then text. */
function mintOrder(a: OwnedObjekt, b: OwnedObjekt): number {
  return (
    a.objektId.length - b.objektId.length || compareText(a.objektId, b.objektId)
  );
}

/** An estimated serial of 0 is unknown: last, whichever way serials sort. */
function unknownSerial(objekt: OwnedObjekt): number {
  return objekt.serialEstimated && objekt.serial <= 0 ? 1 : 0;
}

function compareText(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}
