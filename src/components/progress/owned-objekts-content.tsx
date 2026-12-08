"use client";

import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { InfoIcon, Loader2Icon, RotateCwIcon } from "lucide-react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { type ReactNode, useEffect, useMemo, useState } from "react";
import {
  defaultFilters,
  ObjektFilterBar,
  type ObjektFilterState,
} from "@/components/objekt/objekt-filter-bar";
import { PerRowDropdown } from "@/components/objekt/per-row-dropdown";
import { TradePagination } from "@/components/objekt/trade-pagination";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { usePerRow } from "@/hooks/use-per-row";
import {
  DEFAULT_OWNED_SORT,
  OWNED_SORT_LABELS,
  OWNED_SORTS,
  type OwnedObjekt,
  type OwnedObjektErrorCode,
  type OwnedObjektPageResponse,
  type OwnedObjektQuery,
  type OwnedSort,
  objektsTabUrlSearch,
  ownedObjektSearchParams,
  parseOwnedObjektParams,
  type TransferableFilter,
} from "@/lib/owned-objekt-params";
import { cn } from "@/lib/utils";
import { OwnedObjektCard, OwnedObjektDialog } from "./owned-objekt-card";

const SEARCH_DEBOUNCE_MS = 350;

const TRANSFERABLE_OPTIONS: { value: TransferableFilter; label: string }[] = [
  { value: "all", label: "All" },
  { value: "yes", label: "Transferable" },
  { value: "no", label: "Not transferable" },
];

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
  const [page, setPage] = useState(initial.ok ? initial.value.page : 1);
  const [open, setOpen] = useState<OwnedObjekt | null>(null);
  // Shared with the other objekt grids; saved separately for mobile and
  // desktop.
  const { perRow, setPerRow, gridStyle } = usePerRow();

  // Typing in search shouldn't send a request per keystroke.
  const [search, setSearch] = useState(filters.search);
  useEffect(() => {
    const timer = setTimeout(
      () => setSearch(filters.search),
      SEARCH_DEBOUNCE_MS,
    );
    return () => clearTimeout(timer);
  }, [filters.search]);

  const query = useMemo<OwnedObjektQuery>(
    () => ({
      filters: {
        query: search,
        artist: filters.artist,
        member: filters.member,
        season: filters.season,
        class: filters.class,
        onOffline: filters.on_offline,
      },
      transferable,
      sort,
      page,
      limit: 60,
    }),
    [search, filters, transferable, sort, page],
  );
  const queryString = ownedObjektSearchParams(query).toString();

  // Keep the URL shareable: whatever isn't a default goes in the query.
  // This runs when the tab's own query changes, never because the URL did:
  // the tab stays mounted for a render after switching to Progress, and
  // answering that URL change would write Objekts straight back.
  useEffect(() => {
    const next = objektsTabUrlSearch(window.location.search, queryString);
    if (next === null) return;
    router.replace(next ? `${pathname}?${next}` : pathname, { scroll: false });
  }, [queryString, pathname, router]);

  const result = useQuery<OwnedObjektPageResponse, OwnedObjektsError>({
    queryKey: ["owned-objekts", nickname, queryString],
    queryFn: async ({ signal }) => {
      const res = await fetch(
        `/api/objekts/by-nickname/${encodeURIComponent(nickname)}/owned${queryString ? `?${queryString}` : ""}`,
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
    },
    placeholderData: keepPreviousData,
    staleTime: 60_000,
    retry: false,
  });

  const data = result.data;
  const totalPages = data
    ? Math.max(1, Math.ceil(data.filteredTotal / data.limit))
    : 1;

  // A filter change can leave the page past the end; go back to the last one.
  useEffect(() => {
    if (data && !result.isPlaceholderData && page > totalPages) {
      setPage(totalPages);
    }
  }, [data, result.isPlaceholderData, page, totalPages]);

  function changeFilters(next: ObjektFilterState) {
    onFiltersChange(next);
    setPage(1);
  }

  function changePage(next: number) {
    setPage(next);
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  const filtersActive =
    Boolean(filters.search) ||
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
        onChange={changeFilters}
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
              onClick={() => {
                setTransferable(option.value);
                setPage(1);
              }}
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
                onValueChange={(value) => {
                  setSort(value as OwnedSort);
                  setPage(1);
                }}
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

      {result.error && !data ? (
        <OwnedObjektsErrorState
          error={result.error}
          retrying={result.isFetching}
          onRetry={() => result.refetch()}
        />
      ) : !data ? (
        <OwnedObjektsSkeleton gridStyle={gridStyle} />
      ) : (
        <div className="space-y-4">
          <OwnedObjektsSummary
            response={data}
            filtersActive={filtersActive}
            updating={result.isFetching}
          />

          {result.error && (
            <p className="text-sm text-amber-600 dark:text-amber-400">
              Couldn&apos;t refresh: {result.error.message}{" "}
              <button
                type="button"
                className="underline underline-offset-2"
                onClick={() => result.refetch()}
              >
                Retry
              </button>
            </p>
          )}

          {data.summary.total === 0 ? (
            <EmptyMessage title={`${nickname} owns no objekts on Base yet`}>
              COSMO moved every objekt to new Base wallets in December 2026, and
              some Abstract objekts weren&apos;t reminted. Only objekts in this
              account&apos;s Base wallet are listed.
            </EmptyMessage>
          ) : data.results.length === 0 ? (
            <EmptyMessage title="No objekts match these filters">
              <Button
                variant="outline"
                size="sm"
                onClick={() => {
                  changeFilters(defaultFilters);
                  setTransferable("all");
                }}
              >
                Clear filters
              </Button>
            </EmptyMessage>
          ) : (
            <div
              className={cn(
                "grid gap-1 transition-opacity sm:gap-2",
                result.isPlaceholderData && "opacity-60",
              )}
              style={gridStyle}
            >
              {data.results.map((objekt, index) => (
                <OwnedObjektCard
                  key={objekt.objektId}
                  objekt={objekt}
                  priority={index < perRow * 2}
                  onOpen={setOpen}
                />
              ))}
            </div>
          )}

          <TradePagination
            page={data.page}
            totalPages={totalPages}
            total={data.filteredTotal}
            limit={data.limit}
            onPageChange={changePage}
            itemLabel="objekts"
          />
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

function OwnedObjektsSummary({
  response,
  filtersActive,
  updating,
}: {
  response: OwnedObjektPageResponse;
  filtersActive: boolean;
  updating: boolean;
}) {
  const { summary } = response;
  const n = (value: number) => value.toLocaleString();

  return (
    <div className="space-y-1">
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
        {filtersActive && (
          <>
            <span className="text-muted-foreground">·</span>
            <span className="text-muted-foreground">
              {n(response.filteredTotal)} match
            </span>
          </>
        )}
        {updating && (
          <Loader2Icon
            className="h-3.5 w-3.5 animate-spin text-muted-foreground"
            aria-label="Updating"
          />
        )}
      </p>
      <p className="flex gap-1.5 text-xs text-muted-foreground">
        <InfoIcon className="mt-px h-3.5 w-3.5 shrink-0" aria-hidden="true" />
        <span>
          Only objekts in this account&apos;s Base wallet are listed. Some
          Abstract objekts weren&apos;t reminted, and transferable status can
          lag for a few days after the move. Newest means newest minted: we
          don&apos;t have received dates, so a traded objekt sorts by when it
          was minted.
          {summary.estimatedSerials > 0 &&
            ` A ~ before a serial means it's estimated (${n(summary.estimatedSerials)} here).`}
        </span>
      </p>
    </div>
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
  children: ReactNode;
}) {
  return (
    <div className="space-y-3 py-12 text-center">
      <p className="font-semibold">{title}</p>
      <div className="mx-auto max-w-md text-sm text-muted-foreground">
        {children}
      </div>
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
