"use client";

import { type InfiniteData, useInfiniteQuery } from "@tanstack/react-query";
import { Loader2Icon, RotateCwIcon } from "lucide-react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import {
  type ReactNode,
  useDeferredValue,
  useEffect,
  useMemo,
  useState,
} from "react";
import {
  defaultFilters,
  ObjektFilterBar,
  type ObjektFilterState,
} from "@/components/objekt/objekt-filter-bar";
import { PerRowDropdown } from "@/components/objekt/per-row-dropdown";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { usePerRow } from "@/hooks/use-per-row";
import type { InventoryFilters } from "@/lib/inventory-filter-match";
import {
  DEFAULT_OWNED_SORT,
  decodeOwnedChunk,
  OWNED_DEFAULT_LIMIT,
  OWNED_SORT_LABELS,
  OWNED_SORTS,
  type OwnedObjekt,
  type OwnedObjektChunkResponse,
  type OwnedObjektErrorCode,
  type OwnedObjektSummary,
  type OwnedSort,
  objektsTabUrlSearch,
  ownedObjektSearchParams,
  parseOwnedObjektParams,
  type TransferableFilter,
} from "@/lib/owned-objekt-params";
import { filterOwnedObjekts, sortOwnedObjekts } from "@/lib/owned-objekt-view";
import { cn } from "@/lib/utils";
import { OwnedObjektDialog } from "./owned-objekt-card";
import { OwnedObjektVirtualGrid } from "./owned-objekt-virtual-grid";

// The whole wallet is read once, in chunks of up to 20,000 objekts, and every
// filter and sort after that runs in the browser: no request per change, and
// a filter always sees every objekt. Only the rows on screen are drawn.

// Only for the URL: filtering itself follows every keystroke.
const URL_DEBOUNCE_MS = 350;

const TRANSFERABLE_OPTIONS: { value: TransferableFilter; label: string }[] = [
  { value: "all", label: "All" },
  { value: "yes", label: "Transferable" },
  { value: "no", label: "Not transferable" },
];

type OwnedChunks = InfiniteData<OwnedObjektChunkResponse, string | null>;

class OwnedObjektsError extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly code: OwnedObjektErrorCode | null,
  ) {
    super(message);
  }
}

/** The shared collection filters an Objekts tab URL carries. */
export function filtersFromOwnedObjektUrl(
  params: URLSearchParams,
): ObjektFilterState {
  const parsed = parseOwnedObjektParams(params);
  if (!parsed.ok) return defaultFilters;
  const { filters } = parsed.value;
  return {
    ...defaultFilters,
    search: filters.query ?? "",
    artist: filters.artist ?? [],
    member: filters.member ?? [],
    season: filters.season ?? [],
    class: filters.class ?? [],
    on_offline: filters.onOffline ?? [],
  };
}

function inventoryFilters(
  filters: ObjektFilterState,
  query: string,
): InventoryFilters {
  return {
    query,
    artist: filters.artist,
    member: filters.member,
    season: filters.season,
    class: filters.class,
    onOffline: filters.on_offline,
  };
}

interface Props {
  nickname: string;
  /** Shared with the Progress tab, so switching tabs keeps them. */
  filters: ObjektFilterState;
  onFiltersChange: (filters: ObjektFilterState) => void;
}

export function OwnedObjektsContent({
  nickname,
  filters,
  onFiltersChange,
}: Props) {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();

  // Read once on mount: from then on this state drives the URL, not the
  // other way round.
  const [initial] = useState(() =>
    parseOwnedObjektParams(new URLSearchParams(searchParams.toString())),
  );
  const [transferable, setTransferable] = useState<TransferableFilter>(
    initial.ok ? initial.value.transferable : "all",
  );
  const [sort, setSort] = useState<OwnedSort>(
    initial.ok ? initial.value.sort : DEFAULT_OWNED_SORT,
  );
  const [open, setOpen] = useState<OwnedObjekt | null>(null);
  // Shared with the other objekt grids; saved separately for mobile and
  // desktop.
  const { perRow, setPerRow, gridStyle } = usePerRow();

  // Keep the URL shareable: whatever isn't a default goes in the query.
  // This runs when the tab's own query changes, never because the URL did:
  // the tab stays mounted for a render after switching to Progress, and
  // answering that URL change would write Objekts straight back.
  const [urlSearch, setUrlSearch] = useState(filters.search);
  useEffect(() => {
    const timer = setTimeout(
      () => setUrlSearch(filters.search),
      URL_DEBOUNCE_MS,
    );
    return () => clearTimeout(timer);
  }, [filters.search]);
  const queryString = ownedObjektSearchParams({
    filters: inventoryFilters(filters, urlSearch),
    transferable,
    sort,
    page: 1,
    limit: OWNED_DEFAULT_LIMIT,
  }).toString();
  useEffect(() => {
    const next = objektsTabUrlSearch(window.location.search, queryString);
    if (next === null) return;
    router.replace(next ? `${pathname}?${next}` : pathname, { scroll: false });
  }, [queryString, pathname, router]);

  const result = useInfiniteQuery<
    OwnedObjektChunkResponse,
    OwnedObjektsError,
    OwnedChunks,
    readonly unknown[],
    string | null
  >({
    queryKey: ["owned-objekts-all", nickname],
    queryFn: ({ pageParam, signal }) =>
      fetchOwnedObjektChunk(nickname, pageParam, signal),
    initialPageParam: null,
    getNextPageParam: (last) => last.nextCursor ?? undefined,
    staleTime: 5 * 60_000,
    retry: false,
  });

  // Every chunk, one after another; an error waits for Retry.
  const { hasNextPage, isFetching, isError, fetchNextPage } = result;
  useEffect(() => {
    if (hasNextPage && !isFetching && !isError) {
      void fetchNextPage({ cancelRefetch: false });
    }
  }, [hasNextPage, isFetching, isError, fetchNextPage]);

  const chunks = result.data?.pages;
  const summary = chunks?.[0]?.summary ?? null;
  // Chunks follow each other by objekt id, so none repeats another's.
  const all = useMemo(() => (chunks ?? []).flatMap(decodedChunk), [chunks]);
  const loadingMore = hasNextPage || result.isFetchingNextPage;

  // Filtering 100k objekts takes a moment: the controls answer first, and
  // the grid catches up.
  const view = useMemo(
    () => ({
      filters: inventoryFilters(filters, filters.search),
      transferable,
      sort,
    }),
    [filters, transferable, sort],
  );
  const shown = useDeferredValue(view);
  const sorted = useMemo(
    () => sortOwnedObjekts(all, shown.sort),
    [all, shown.sort],
  );
  const visible = useMemo(
    () => filterOwnedObjekts(sorted, shown.filters, shown.transferable),
    [sorted, shown.filters, shown.transferable],
  );
  const catchingUp = shown !== view;

  const filtersActive =
    Boolean(filters.search.trim()) ||
    filters.artist.length > 0 ||
    filters.member.length > 0 ||
    filters.season.length > 0 ||
    filters.class.length > 0 ||
    filters.on_offline.length > 0 ||
    transferable !== "all";

  return (
    <div className="space-y-4">
      <ObjektFilterBar
        filters={filters}
        onChange={onFiltersChange}
        showSort={false}
        showFilterMode={false}
        searchPlaceholder="Search: jw a201z, sy divine, !dco #1-100…"
      />

      <div className="flex flex-wrap items-center gap-2">
        <div
          role="radiogroup"
          aria-label="Transferable"
          className="flex gap-0.5 rounded-md border p-0.5"
        >
          {TRANSFERABLE_OPTIONS.map((option) => (
            // biome-ignore lint/a11y/useSemanticElements: a segmented control, styled like the Haves/Wants toggle.
            <button
              key={option.value}
              type="button"
              role="radio"
              aria-checked={transferable === option.value}
              onClick={() => setTransferable(option.value)}
              className={cn(
                "rounded px-2.5 py-1 text-xs font-medium transition-colors",
                transferable === option.value
                  ? "bg-primary text-primary-foreground"
                  : "text-muted-foreground hover:text-foreground",
              )}
            >
              {option.label}
            </button>
          ))}
        </div>

        <div className="ml-auto flex gap-2">
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button variant="outline" size="sm" className="h-9 text-xs">
                Sort: {OWNED_SORT_LABELS[sort]}
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              <DropdownMenuRadioGroup
                value={sort}
                onValueChange={(value) => setSort(value as OwnedSort)}
              >
                {OWNED_SORTS.map((value) => (
                  <DropdownMenuRadioItem key={value} value={value}>
                    {OWNED_SORT_LABELS[value]}
                  </DropdownMenuRadioItem>
                ))}
              </DropdownMenuRadioGroup>
            </DropdownMenuContent>
          </DropdownMenu>
          <PerRowDropdown
            value={perRow}
            onChange={setPerRow}
            className="h-9 text-xs"
          />
        </div>
      </div>

      {result.error && !result.data ? (
        <OwnedObjektsErrorState
          error={result.error}
          retrying={result.isFetching}
          onRetry={() => result.refetch()}
        />
      ) : !result.data || !summary ? (
        <OwnedObjektsSkeleton gridStyle={gridStyle} />
      ) : (
        <div className="space-y-4">
          <OwnedObjektsSummary
            summary={summary}
            loaded={all.length}
            loadingMore={loadingMore && !result.isFetchNextPageError}
            matches={filtersActive ? visible.length : null}
            updating={catchingUp || (result.isFetching && !loadingMore)}
          />

          {result.error && (
            <p className="text-sm text-amber-600 dark:text-amber-400">
              {result.isFetchNextPageError
                ? `Couldn't load the rest of the collection: ${result.error.message}`
                : `Couldn't refresh: ${result.error.message}`}{" "}
              <button
                type="button"
                className="underline underline-offset-2"
                onClick={() =>
                  result.isFetchNextPageError
                    ? void fetchNextPage()
                    : void result.refetch()
                }
              >
                Retry
              </button>
            </p>
          )}

          {summary.total === 0 ? (
            <EmptyMessage title={`${nickname} owns no objekts`} />
          ) : visible.length === 0 && !catchingUp ? (
            <EmptyMessage title="No objekts match these filters">
              {loadingMore && (
                <p>The rest of the collection is still loading.</p>
              )}
              <Button
                variant="outline"
                size="sm"
                onClick={() => {
                  onFiltersChange(defaultFilters);
                  setTransferable("all");
                }}
              >
                Clear filters
              </Button>
            </EmptyMessage>
          ) : (
            <OwnedObjektVirtualGrid
              objekts={visible}
              perRow={perRow}
              gridStyle={gridStyle}
              onOpen={setOpen}
              className={cn("transition-opacity", catchingUp && "opacity-60")}
            />
          )}
        </div>
      )}

      <OwnedObjektDialog
        objekt={open}
        onOpenChange={(isOpen) => {
          if (!isOpen) setOpen(null);
        }}
      />
    </div>
  );
}

// A chunk is decoded once, not again each time another one arrives.
const decodedChunks = new WeakMap<OwnedObjektChunkResponse, OwnedObjekt[]>();

function decodedChunk(chunk: OwnedObjektChunkResponse): OwnedObjekt[] {
  let decoded = decodedChunks.get(chunk);
  if (!decoded) {
    decoded = decodeOwnedChunk(chunk);
    decodedChunks.set(chunk, decoded);
  }
  return decoded;
}

async function fetchOwnedObjektChunk(
  nickname: string,
  cursor: string | null,
  signal: AbortSignal,
): Promise<OwnedObjektChunkResponse> {
  const res = await fetch(
    `/api/objekts/by-nickname/${encodeURIComponent(nickname)}/owned/all${cursor ? `?cursor=${cursor}` : ""}`,
    { signal },
  );
  if (!res.ok) {
    const body = (await res.json().catch(() => ({}))) as {
      error?: string;
      code?: OwnedObjektErrorCode;
    };
    throw new OwnedObjektsError(
      body.error ?? "Failed to load objekts",
      res.status,
      body.code ?? null,
    );
  }
  return res.json();
}

function OwnedObjektsSummary({
  summary,
  loaded,
  loadingMore,
  matches,
  updating,
}: {
  summary: OwnedObjektSummary;
  loaded: number;
  loadingMore: boolean;
  /** How many objekts the filters let through, when any are set. */
  matches: number | null;
  updating: boolean;
}) {
  const n = (value: number) => value.toLocaleString();

  return (
    <p className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm">
      <span>
        <span className="font-semibold">{n(summary.total)}</span> objekts
      </span>
      <span className="text-muted-foreground">·</span>
      <span>
        <span className="font-semibold">{n(summary.transferable)}</span>{" "}
        transferable
      </span>
      <span className="text-muted-foreground">·</span>
      <span>
        <span className="font-semibold">{n(summary.collections)}</span>{" "}
        collections
      </span>
      {matches !== null && (
        <>
          <span className="text-muted-foreground">·</span>
          <span className="text-muted-foreground">
            {n(matches)} match{loadingMore && " so far"}
          </span>
        </>
      )}
      {loadingMore ? (
        <span className="flex items-center gap-1.5 text-muted-foreground">
          <Loader2Icon
            className="h-3.5 w-3.5 animate-spin"
            aria-hidden="true"
          />
          Loading {n(loaded)} of {n(summary.total)}…
        </span>
      ) : (
        updating && (
          <Loader2Icon
            className="h-3.5 w-3.5 animate-spin text-muted-foreground"
            aria-label="Updating"
          />
        )
      )}
    </p>
  );
}

function OwnedObjektsErrorState({
  error,
  retrying,
  onRetry,
}: {
  error: OwnedObjektsError;
  retrying: boolean;
  onRetry: () => void;
}) {
  const title =
    error.code === "indexer_unavailable"
      ? "Objekt data is unavailable right now"
      : error.status === 404
        ? "Cosmo user not found"
        : error.status === 429
          ? "Too many requests"
          : error.code === "cosmo_unavailable"
            ? "Cosmo is unavailable right now"
            : "Couldn't load objekts";
  const detail =
    error.code === "indexer_unavailable"
      ? "We couldn't reach our objekt indexer. Nothing is wrong with your objekts; try again in a minute."
      : error.status === 404
        ? null
        : error.message;

  return (
    <div className="rounded-lg border border-border bg-card px-4 py-10 text-center">
      <p className="font-semibold">{title}</p>
      {detail && (
        <p className="mx-auto mt-1 max-w-md text-sm text-muted-foreground">
          {detail}
        </p>
      )}
      {error.status !== 404 && (
        <Button
          variant="outline"
          size="sm"
          className="mt-4 gap-2"
          onClick={onRetry}
          disabled={retrying}
        >
          {retrying ? (
            <Loader2Icon className="h-4 w-4 animate-spin" />
          ) : (
            <RotateCwIcon className="h-4 w-4" />
          )}
          Try again
        </Button>
      )}
    </div>
  );
}

function EmptyMessage({
  title,
  children,
}: {
  title: string;
  children?: ReactNode;
}) {
  return (
    <div className="space-y-3 py-12 text-center">
      <p className="font-semibold">{title}</p>
      {children && (
        <div className="mx-auto max-w-md text-sm text-muted-foreground">
          {children}
        </div>
      )}
    </div>
  );
}

function OwnedObjektsSkeleton({
  gridStyle,
}: {
  gridStyle: { gridTemplateColumns: string };
}) {
  return (
    <div className="space-y-4" aria-busy="true">
      <div className="h-5 w-72 max-w-full animate-pulse rounded bg-muted" />
      <div className="grid gap-1 sm:gap-2" style={gridStyle}>
        {Array.from({ length: 16 }, (_, i) => `owned-sk-${i}`).map((id) => (
          <div key={id} className="space-y-1">
            <div className="aspect-[11/17] w-full animate-pulse rounded bg-muted" />
            <div className="mx-auto h-3 w-2/3 animate-pulse rounded bg-muted" />
          </div>
        ))}
      </div>
    </div>
  );
}
