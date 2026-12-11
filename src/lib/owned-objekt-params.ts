import type { InventoryFilters } from "@/lib/inventory-filter-match";

// The "Objekts" tab on a collection page: every objekt a wallet owns, not only
// the transferable ones the trade inventory lists. This module is shared by
// the API route and the client, so it holds no database code; the queries are
// in owned-objekt-list.ts.

export const OWNED_SORTS = [
  "newest",
  "oldest",
  "season_desc",
  "season_asc",
  "serial_asc",
  "serial_desc",
  "member",
] as const;
export type OwnedSort = (typeof OWNED_SORTS)[number];
export const DEFAULT_OWNED_SORT: OwnedSort = "newest";

// "Newest" is mint order (token ids count up as objekts are minted, and
// carried over unchanged from Abstract). The indexer stores no received date:
// transfers between users aren't kept. Most objekts are minted straight to
// the buyer, so this matches received order for those; a traded objekt sorts
// by when it was minted.
export const OWNED_SORT_LABELS: Record<OwnedSort, string> = {
  newest: "Newest",
  oldest: "Oldest",
  season_desc: "Newest season",
  season_asc: "Oldest season",
  serial_asc: "Lowest serial",
  serial_desc: "Highest serial",
  member: "Member A–Z",
};

export const TRANSFERABLE_FILTERS = ["all", "yes", "no"] as const;
export type TransferableFilter = (typeof TRANSFERABLE_FILTERS)[number];

export const OWNED_DEFAULT_LIMIT = 60;
export const OWNED_MAX_LIMIT = 120;
const MAX_QUERY_LENGTH = 200;
const MAX_FILTER_VALUES = 20;
const MAX_PAGE = 10_000;

const LIST_PARAMS = {
  artist: "artist",
  member: "member",
  season: "season",
  class: "class",
  onOffline: "on_offline",
} as const satisfies Record<Exclude<keyof InventoryFilters, "query">, string>;

export type OwnedObjektQuery = {
  filters: InventoryFilters;
  transferable: TransferableFilter;
  sort: OwnedSort;
  page: number;
  limit: number;
};

export type OwnedObjekt = {
  objektId: string;
  collectionId: string;
  artist: string;
  member: string;
  season: string;
  collectionNo: string;
  class: string;
  onOffline: string;
  thumbnailImage: string;
  frontImage: string;
  /** Empty for collections first seen on Base: no back image yet. */
  backImage: string;
  accentColor: string;
  serial: number;
  /** True when `serial` is an estimate (or 0 = unknown), never exact. */
  serialEstimated: boolean;
  transferable: boolean;
};

export type OwnedObjektSummary = {
  total: number;
  transferable: number;
  collections: number;
};

export type OwnedObjektPageResponse = {
  address: string;
  page: number;
  limit: number;
  sort: OwnedSort;
  filteredTotal: number;
  summary: OwnedObjektSummary;
  results: OwnedObjekt[];
};

// The whole wallet, for filtering and sorting in the browser: read in chunks
// of this many objekts, newest first, each chunk picking up after the last
// objekt id of the one before.
export const OWNED_CHUNK_SIZE = 20_000;

/** What every copy of one collection shares. */
export type OwnedCollectionInfo = Omit<
  OwnedObjekt,
  "objektId" | "serial" | "serialEstimated" | "transferable"
>;

/**
 * One objekt in a chunk: its id, the index of its collection in the chunk's
 * `collections`, its serial, and OWNED_COPY_* flags. Tuples rather than
 * objects keep a 100k-objekt wallet a few MB smaller.
 */
export type OwnedCopy = [
  objektId: string,
  collection: number,
  serial: number,
  flags: number,
];
export const OWNED_COPY_TRANSFERABLE = 1;
export const OWNED_COPY_SERIAL_ESTIMATED = 2;

export type OwnedObjektChunkResponse = {
  address: string;
  /** Whole-wallet counts, on the first chunk only. */
  summary: OwnedObjektSummary | null;
  /** Pass back as `cursor` for the next chunk; null after the last. */
  nextCursor: string | null;
  collections: OwnedCollectionInfo[];
  copies: OwnedCopy[];
};

/** A chunk cursor is an objekt id: a decimal token id. */
export function parseOwnedCursor(value: string | null): string | null {
  return value && /^\d{1,80}$/.test(value) ? value : null;
}

export function decodeOwnedChunk(
  chunk: OwnedObjektChunkResponse,
): OwnedObjekt[] {
  const list: OwnedObjekt[] = [];
  for (const [objektId, index, serial, flags] of chunk.copies) {
    const collection = chunk.collections[index];
    if (!collection) continue;
    list.push({
      ...collection,
      objektId,
      serial,
      serialEstimated: (flags & OWNED_COPY_SERIAL_ESTIMATED) !== 0,
      transferable: (flags & OWNED_COPY_TRANSFERABLE) !== 0,
    });
  }
  return list;
}

export type OwnedObjektErrorCode =
  | "bad_request"
  | "not_found"
  | "rate_limited"
  | "cosmo_unavailable"
  | "indexer_unavailable";

export type OwnedObjektErrorResponse = {
  error: string;
  code: OwnedObjektErrorCode;
};

export function defaultOwnedObjektQuery(): OwnedObjektQuery {
  return {
    filters: {
      query: "",
      artist: [],
      member: [],
      season: [],
      class: [],
      onOffline: [],
    },
    transferable: "all",
    sort: DEFAULT_OWNED_SORT,
    page: 1,
    limit: OWNED_DEFAULT_LIMIT,
  };
}

export type ParseResult =
  | { ok: true; value: OwnedObjektQuery }
  | { ok: false; error: string };

/**
 * Reads an owned-objekt query from URL params. Unknown sort or transferable
 * values and out-of-range page/limit fall back to defaults, so an old or
 * hand-edited link still opens; only inputs big enough to be abuse are errors.
 */
export function parseOwnedObjektParams(params: URLSearchParams): ParseResult {
  const query = params.get("q")?.trim() ?? "";
  if (query.length > MAX_QUERY_LENGTH) {
    return { ok: false, error: "Search query too long" };
  }

  const lists = {} as Record<keyof typeof LIST_PARAMS, string[]>;
  for (const [field, key] of Object.entries(LIST_PARAMS) as Array<
    [keyof typeof LIST_PARAMS, string]
  >) {
    const values = [...new Set(params.getAll(key).filter(Boolean))];
    if (values.length > MAX_FILTER_VALUES) {
      return { ok: false, error: "Too many filter values" };
    }
    lists[field] = values;
  }

  const sortParam = params.get("sort");
  const transferableParam = params.get("transferable");

  return {
    ok: true,
    value: {
      filters: { query, ...lists },
      transferable: isOneOf(TRANSFERABLE_FILTERS, transferableParam)
        ? transferableParam
        : "all",
      sort: isOneOf(OWNED_SORTS, sortParam) ? sortParam : DEFAULT_OWNED_SORT,
      page: parsePositiveInt(params.get("page"), 1, MAX_PAGE),
      limit: parsePositiveInt(
        params.get("limit"),
        OWNED_DEFAULT_LIMIT,
        OWNED_MAX_LIMIT,
      ),
    },
  };
}

/**
 * The inverse of parseOwnedObjektParams. Defaults are left out, so the page
 * URL stays short and an unfiltered first page is just `?view=objekts`.
 */
export function ownedObjektSearchParams(
  query: OwnedObjektQuery,
  { includeLimit = false }: { includeLimit?: boolean } = {},
): URLSearchParams {
  const params = new URLSearchParams();
  const search = query.filters.query?.trim();
  if (search) params.set("q", search);
  for (const [field, key] of Object.entries(LIST_PARAMS) as Array<
    [keyof typeof LIST_PARAMS, string]
  >) {
    for (const value of query.filters[field] ?? []) params.append(key, value);
  }
  if (query.transferable !== "all") {
    params.set("transferable", query.transferable);
  }
  if (query.sort !== DEFAULT_OWNED_SORT) params.set("sort", query.sort);
  if (query.page > 1) params.set("page", String(query.page));
  if (includeLimit) params.set("limit", String(query.limit));
  return params;
}

export function hasOwnedObjektFilters(query: OwnedObjektQuery): boolean {
  const { filters } = query;
  return Boolean(
    filters.query?.trim() ||
      filters.artist?.length ||
      filters.member?.length ||
      filters.season?.length ||
      filters.class?.length ||
      filters.onOffline?.length,
  );
}

/**
 * A serial as it may be shown. An estimated serial gets a "~" so it never
 * reads as COSMO's real number; an estimated 0 means nobody knows it.
 */
export function formatOwnedSerial(
  serial: number,
  serialEstimated: boolean,
): string {
  if (serialEstimated && serial <= 0) return "Serial unknown";
  const padded = `#${String(serial).padStart(5, "0")}`;
  return serialEstimated ? `~${padded}` : padded;
}

const IDNTT_SEASON_ORDER: Record<string, number> = {
  spring: 1,
  summer: 2,
  autumn: 3,
  winter: 4,
};

/**
 * A number that orders seasons by release, oldest lowest. tripleS/ARTMS
 * seasons cycle Atom → Ever, then the number goes up (Ever01 < Atom02).
 * idntt's run Spring → Winter, and a Winter belongs to the year before its
 * number (Winter26 follows Autumn25). Mirrors seasonRankSql in
 * owned-objekt-list.ts; keep the two in step.
 */
export function seasonRank(season: string): number {
  const idntt = season.match(/^(spring|summer|autumn|winter)(\d{2})$/i);
  if (idntt) {
    const name = (idntt[1] ?? "").toLowerCase();
    const year = Number(idntt[2]) - (name === "winter" ? 1 : 0);
    return year * 100 + (IDNTT_SEASON_ORDER[name] ?? 0);
  }
  const cycled = season.match(/^([a-z])[a-z]*(\d{2})$/i);
  if (cycled) {
    const letter = (cycled[1] ?? "a").toLowerCase().charCodeAt(0) - 96;
    return Number(cycled[2]) * 100 + letter;
  }
  return 0;
}

function isOneOf<T extends string>(
  values: readonly T[],
  value: string | null,
): value is T {
  return value !== null && (values as readonly string[]).includes(value);
}

function parsePositiveInt(value: string | null, fallback: number, max: number) {
  const parsed = Number(value);
  if (!Number.isInteger(parsed) || parsed < 1) return fallback;
  return Math.min(parsed, max);
}

// A collector's page has two tabs. Value is the default (objekt.my/@nick);
// Grids is /@nick/grids, which the proxy serves as the overview with
// `?view=progress`, and keeps nothing else. Value replaced the Objekts tab,
// so an old ?view=objekts link opens Value.
export type CollectionView = "value" | "progress";
export const PROGRESS_VIEW = "progress";

/**
 * The tab a collection URL opens. The browser sees /@nick/grids; a server
 * render of the rewritten request may see ?view=progress instead, so both
 * count, and the two always agree.
 */
export function collectionView(
  pathname: string,
  params: URLSearchParams,
): CollectionView {
  return /\/grids\/?$/.test(pathname) || params.get("view") === PROGRESS_VIEW
    ? "progress"
    : "value";
}

/**
 * The query string the Objekts tab should write for `queryString`, given the
 * current location, or null to leave the URL alone. Null once the URL says
 * Grids: the tab switch has already happened, and writing here would
 * switch it straight back. An old `?view=objekts` link is rewritten without
 * the view, since Objekts is the default.
 */
export function objektsTabUrlSearch(
  current: { pathname: string; search: string },
  queryString: string,
): string | null {
  const params = new URLSearchParams(current.search);
  if (collectionView(current.pathname, params) === "progress") return null;
  return params.toString() === queryString ? null : queryString;
}
