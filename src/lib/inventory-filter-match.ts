import { normalizeArtistId } from "@/lib/artist-utils";
import { decodeGroupedValue } from "@/lib/filter-utils";
import {
  parseObjektSearchGroups,
  resolveObjektMemberAlias,
} from "@/lib/objekt-search";
import { matchesReprintTerm, parseReprintTerm } from "@/lib/reprint";

// The inventory search and filters, evaluated in memory. This is the same
// predicate buildInventoryConditions() in indexer-owned-objekts.ts builds as
// SQL, for rows read from the objekt.top API while the indexer is down; keep
// the two in step.

export type InventoryFilters = {
  query?: string;
  artist?: string[];
  member?: string[];
  season?: string[];
  class?: string[];
  onOffline?: string[];
};

export type InventoryFilterRow = {
  collectionId: string;
  artist: string;
  member: string;
  collectionNo: string;
  season: string;
  class: string;
  onOffline: string;
  serial: number;
};

export type CollectionRange = {
  start: {
    seasonCode: string;
    seasonNumber: number;
    collectionNo: string;
    type: string;
  };
  end: {
    seasonCode: string;
    seasonNumber: number;
    collectionNo: string;
    type: string;
  };
};

export function parseCollectionRange(term: string): CollectionRange | null {
  const match = term.match(/^([a-z]*)(\d{3})([az]?)-([a-z]*)(\d{3})([az]?)$/i);
  if (!match) return null;
  const [
    ,
    startPrefix = "",
    startNo = "",
    startType = "",
    endPrefix = "",
    endNo = "",
    endType = "",
  ] = match;
  return {
    start: {
      seasonCode: startPrefix.charAt(0).toLowerCase(),
      seasonNumber: startPrefix.length,
      collectionNo: startNo,
      type: startType.toLowerCase(),
    },
    end: {
      seasonCode: endPrefix.charAt(0).toLowerCase(),
      seasonNumber: endPrefix.length,
      collectionNo: endNo,
      type: endType.toLowerCase(),
    },
  };
}

export function toSeasonRangeKey(code: string, number: number) {
  return `${String(number).padStart(2, "0")}${code.toLowerCase()}`;
}

/** The season bounds of a range, or null when the range names no season. */
export function seasonRangeBounds(
  range: CollectionRange,
): { start: string; end: string } | null {
  if (!range.start.seasonNumber && !range.end.seasonNumber) return null;
  return {
    start: toSeasonRangeKey(
      range.start.seasonCode || range.end.seasonCode || "a",
      range.start.seasonNumber || range.end.seasonNumber,
    ),
    end: toSeasonRangeKey(
      range.end.seasonCode || range.start.seasonCode || "z",
      range.end.seasonNumber || range.start.seasonNumber || 99,
    ),
  };
}

export function toIndexerArtist(artist: string) {
  const normalized = normalizeArtistId(artist);
  return normalized === "tripleS" ? "triples" : normalized;
}

function between(value: string, low: string, high: string) {
  return value >= low && value <= high;
}

// ILIKE: case-insensitive, `%` any run, `_` one character, `\` escapes.
function likeToRegExp(pattern: string): RegExp {
  let source = "";
  for (let i = 0; i < pattern.length; i++) {
    const char = pattern[i];
    if (char === "\\" && i + 1 < pattern.length) {
      i++;
      source += pattern[i].replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    } else if (char === "%") {
      source += ".*";
    } else if (char === "_") {
      source += ".";
    } else {
      source += char.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    }
  }
  return new RegExp(`^${source}$`, "is");
}

type RowTest = (row: InventoryFilterRow) => boolean;

/** One search term as a test, with its parsing and pattern done once. */
function compileSearchTerm(term: string): RowTest {
  const serialMatch = term.match(/^#(\d+)(?:-(\d+))?$/);
  if (serialMatch) {
    const start = Number(serialMatch[1]);
    const end = Number(serialMatch[2] ?? serialMatch[1]);
    const low = Math.min(start, end);
    const high = Math.max(start, end);
    return (row) => row.serial >= low && row.serial <= high;
  }

  const range = parseCollectionRange(term);
  if (range) {
    const seasons = seasonRangeBounds(range);
    return (row) => {
      const collectionNo = row.collectionNo.toLowerCase();
      if (
        !between(
          collectionNo.slice(0, 3),
          range.start.collectionNo,
          range.end.collectionNo,
        )
      ) {
        return false;
      }
      if (
        !between(
          collectionNo.charAt(3) || "a",
          range.start.type || "a",
          range.end.type || range.start.type || "z",
        )
      ) {
        return false;
      }
      if (seasons) {
        const season = row.season.toLowerCase();
        const key = season.slice(-2) + season.slice(0, 1);
        if (!between(key, seasons.start, seasons.end)) return false;
      }
      return true;
    };
  }

  if (parseReprintTerm(term)) return (row) => matchesReprintTerm(term, row);

  const classShortcut = term.match(/^([a-z])co$/i);
  if (classShortcut) {
    const initial = classShortcut[1]?.toLowerCase();
    return (row) => row.class.toLowerCase().charAt(0) === initial;
  }

  const memberAlias = resolveObjektMemberAlias(term);
  const pattern = likeToRegExp(`%${term}%`);
  return (row) =>
    (Boolean(memberAlias) && row.member === memberAlias) ||
    [
      row.member,
      row.collectionId,
      row.collectionNo,
      row.season,
      row.class,
      row.artist,
    ].some((value) => pattern.test(value));
}

function compileSearch(query: string): RowTest | null {
  const groups = parseObjektSearchGroups(query);
  if (groups.length === 0) return null;
  const compiled = groups.map((group) =>
    group.map((rawTerm) => {
      const excluded = rawTerm.startsWith("!");
      const test = compileSearchTerm(excluded ? rawTerm.slice(1) : rawTerm);
      return excluded ? (row: InventoryFilterRow) => !test(row) : test;
    }),
  );
  return (row) => compiled.some((group) => group.every((test) => test(row)));
}

function matchesGrouped(
  row: InventoryFilterRow,
  field: "season" | "class",
  values: string[],
): boolean {
  if (values.length === 0) return true;
  return values.some((value) => {
    const grouped = decodeGroupedValue(value);
    return grouped
      ? row.artist === toIndexerArtist(grouped.artistId) &&
          row[field] === grouped.item
      : row[field] === value;
  });
}

/**
 * The filters as one test, parsed once: for checking many rows against the
 * same filters, such as a whole collection in the browser.
 */
export function inventoryFilterMatcher(filters: InventoryFilters): RowTest {
  const search = compileSearch(filters.query ?? "");
  const artists = filters.artist?.length
    ? new Set(filters.artist.map(toIndexerArtist))
    : null;
  const members = filters.member?.length ? new Set(filters.member) : null;
  const seasons = filters.season ?? [];
  const classes = filters.class ?? [];
  const onlineTypes: string[] = (filters.onOffline ?? []).filter(
    (value) => value === "online" || value === "offline",
  );

  return (row) => {
    if (search && !search(row)) return false;
    if (artists && !artists.has(row.artist)) return false;
    if (members && !members.has(row.member)) return false;
    if (!matchesGrouped(row, "season", seasons)) return false;
    if (!matchesGrouped(row, "class", classes)) return false;
    if (onlineTypes.length && !onlineTypes.includes(row.onOffline)) {
      return false;
    }
    return true;
  };
}

export function matchesInventoryFilters(
  row: InventoryFilterRow,
  filters: InventoryFilters,
): boolean {
  return inventoryFilterMatcher(filters)(row);
}
