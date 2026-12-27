"use client";

import { memo, useDeferredValue, useMemo, useState } from "react";
import {
  defaultFilters,
  ObjektFilterBar,
  type ObjektFilterState,
} from "@/components/objekt/objekt-filter-bar";
import type {
  InventoryValueResponse,
  ValuedCollection,
} from "@/lib/inventory-value";
import { isReprint } from "@/lib/reprint";
import { cn } from "@/lib/utils";
import { useOpenCollection } from "./collection-dialog";
import { ConfidenceBars } from "./confidence-bars";
import { useMoney } from "./currency";
import {
  type Derived,
  type Edition,
  FEW,
  filterCollections,
  groupBy,
  ofEdition,
  SOLID,
  THIN,
} from "./derive";
import { shortName } from "./shared";

type GroupKey = "member" | "season" | "class" | "none";
type Sort = "value" | "floor" | "owned" | "serial";
const PREVIEW = 14;

/**
 * All objekts: the collection grid people already know, with a price on
 * every card and a subtotal on every group.
 */
export function Binder({
  data,
  d,
}: {
  data: InventoryValueResponse;
  d: Derived;
}) {
  const { format: usd } = useMoney();
  const [by, setBy] = useState<GroupKey>("member");
  const [sort, setSort] = useState<Sort>("floor");
  const [hideUnpriced, setHideUnpriced] = useState(false);
  const [edition, setEdition] = useState<Edition>("all");
  const hasReprints = useMemo(() => data.collections.some(isReprint), [data]);
  // A refresh can take the last reprint, and the picker, away.
  const shownEdition = hasReprints ? edition : "all";
  const [open, setOpen] = useState<Set<string>>(() => new Set());

  const [filters, setFilters] = useState<ObjektFilterState>(defaultFilters);
  // Thousands of collections: the search box answers first, the grid follows.
  const shown = useDeferredValue(filters);
  const found = useMemo(
    () => filterCollections(data.collections, shown),
    [data, shown],
  );
  // A search by serial narrows a collection to its matching copies; the
  // dialog still shows all of them.
  const byId = useMemo(
    () => new Map(data.collections.map((c) => [c.collectionId, c])),
    [data],
  );

  const groups = useMemo(() => {
    let rows = ofEdition(found, shownEdition);
    if (hideUnpriced) rows = rows.filter((c) => c.valueUsd !== null);
    const sorted = [...rows].sort((a, b) =>
      sort === "floor"
        ? (b.priceUsd ?? -1) - (a.priceUsd ?? -1)
        : sort === "serial"
          ? Math.min(...a.serials.map((s) => s.serial)) -
            Math.min(...b.serials.map((s) => s.serial))
          : sort === "owned"
            ? b.owned - a.owned || (b.priceUsd ?? -1) - (a.priceUsd ?? -1)
            : (b.valueUsd ?? -1) - (a.valueUsd ?? -1),
    );
    return groupBy(sorted, by === "none" ? () => "All objekts" : (c) => c[by]);
  }, [found, by, sort, hideUnpriced, shownEdition]);

  return (
    <div className="space-y-6">
      <ObjektFilterBar
        filters={filters}
        onChange={setFilters}
        showSort={false}
        showFilterMode={false}
        searchPlaceholder="Search: jw a201z, sy divine, !dco #1-100…"
      />
      <section className="flex flex-wrap items-end justify-between gap-x-10 gap-y-4">
        <div className="ml-auto flex flex-wrap items-center gap-2 text-sm">
          <TierLegend />
          {hasReprints && (
            <Select
              label="Edition"
              value={edition}
              onChange={(v) => setEdition(v as Edition)}
              options={[
                ["all", "All"],
                ["originals", "Originals"],
                ["reprints", "Reprints"],
              ]}
            />
          )}
          <Select
            label="Group"
            value={by}
            onChange={(v) => setBy(v as GroupKey)}
            options={[
              ["member", "Member"],
              ["season", "Season"],
              ["class", "Class"],
              ["none", "None"],
            ]}
          />
          <Select
            label="Sort"
            value={sort}
            onChange={(v) => setSort(v as Sort)}
            options={[
              ["floor", "Price each"],
              ["value", "Total value"],
              ["owned", "Copies owned"],
              ["serial", "Lowest serial"],
            ]}
          />
          <label className="flex h-9 items-center gap-2 rounded-md border border-border px-3 text-muted-foreground">
            <input
              type="checkbox"
              checked={hideUnpriced}
              onChange={(e) => setHideUnpriced(e.target.checked)}
            />
            Counted only
          </label>
        </div>
      </section>

      {groups.length === 0 && (
        <p className="py-10 text-center text-sm text-muted-foreground">
          No objekts found
        </p>
      )}

      {groups.map((g) => {
        const expanded = open.has(g.key) || g.collections.length <= PREVIEW;
        const share = d.totalUsd > 0 ? g.valueUsd / d.totalUsd : 0;
        return (
          <section key={g.key} className="space-y-3">
            <header className="flex items-baseline justify-between gap-3">
              <h2 className="text-lg font-bold tracking-[-0.02em]">
                {g.key}{" "}
                <span className="text-sm font-normal text-muted-foreground">
                  {g.objekts} objekts
                </span>
              </h2>
              <p className="text-sm tabular-nums">
                <span className="font-semibold">{usd(g.valueUsd)}</span>{" "}
                <span className="text-muted-foreground">
                  {Math.round(share * 100)}% of total
                </span>
              </p>
            </header>
            <div className="grid grid-cols-3 gap-3 sm:grid-cols-5 lg:grid-cols-7">
              {(expanded ? g.collections : g.collections.slice(0, PREVIEW)).map(
                (c) => (
                  <PriceCard
                    key={c.collectionId}
                    c={c}
                    full={byId.get(c.collectionId) ?? c}
                  />
                ),
              )}
            </div>
            {!expanded && (
              <button
                type="button"
                onClick={() => setOpen((prev) => new Set(prev).add(g.key))}
                className="w-full rounded-md border border-border py-2 text-sm text-muted-foreground hover:text-foreground"
              >
                Show all {g.collections.length} collections
              </button>
            )}
          </section>
        );
      })}
    </div>
  );
}

const PriceCard = memo(function PriceCard({
  c,
  full,
}: {
  c: ValuedCollection;
  /** The collection with every copy, for the dialog. */
  full: ValuedCollection;
}) {
  const { short: usd } = useMoney();
  const counted = c.valueUsd !== null;
  const asking = !counted && c.floorUsd !== null;
  const lowest = c.serials[0];
  const openCollection = useOpenCollection();
  return (
    <figure className="group space-y-1.5">
      <button
        type="button"
        onClick={() => openCollection(full)}
        aria-label={`Details for ${shortName(c)}`}
        className="relative block w-full rounded-[6px] text-left transition-transform hover:-translate-y-0.5 focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
      >
        {/* biome-ignore lint/performance/noImgElement: dev-only, remote Cosmo images */}
        <img
          src={c.thumbnailImage}
          alt={shortName(c)}
          loading="lazy"
          className={cn(
            "aspect-[5.5/8.5] w-full rounded-[6px] object-cover",
            !counted && "opacity-40 grayscale",
          )}
        />
        {c.owned > 1 && (
          <span className="absolute top-1.5 left-1.5 rounded-[3px] bg-black/75 px-1.5 py-0.5 font-mono text-[10px] text-white">
            ×{c.owned}
          </span>
        )}
        {isReprint(c) && (
          <span
            title="Reprint"
            className="absolute top-1.5 right-1.5 rounded-[3px] bg-black/75 px-1.5 py-0.5 text-[10px] font-bold text-white"
          >
            RS
          </span>
        )}
        <span className="absolute right-1.5 bottom-1.5 left-1.5 flex items-center justify-between gap-1 rounded-[4px] bg-black/80 px-2 py-1 backdrop-blur-sm">
          <span className="text-sm font-bold tabular-nums text-white">
            {counted
              ? `${c.estimated ? "~" : ""}${usd(c.priceUsd)}`
              : asking
                ? `floor ${usd(c.floorUsd)}`
                : "No price"}
          </span>
          <ConfidenceBars tier={c.tier} className="text-white" />
        </span>
      </button>
      <figcaption className="text-center text-xs leading-tight">
        <span className="block truncate">{shortName(c)}</span>
        <span className="block text-muted-foreground tabular-nums">
          {!counted
            ? "not counted"
            : c.estimated
              ? "estimate"
              : c.adjusted
                ? `floor ${usd(c.floorUsd)}`
                : c.owned > 1
                  ? `${usd(c.valueUsd)} for ${c.owned}`
                  : lowest
                    ? `${lowest.estimated ? "~" : ""}#${lowest.serial}`
                    : ""}
        </span>
      </figcaption>
    </figure>
  );
});

/** Key for the bars on each card. */
function TierLegend() {
  const items: [string, string][] = [
    ["High activity", SOLID],
    ["Medium", THIN],
    ["Low", FEW],
  ];
  return (
    <span className="mr-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground">
      {items.map(([label, color]) => (
        <span key={label} className="flex items-center gap-1.5">
          <span
            aria-hidden
            className="size-2.5 rounded-full"
            style={{ backgroundColor: color }}
          />
          {label}
        </span>
      ))}
    </span>
  );
}

function Select({
  label,
  value,
  onChange,
  options,
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
  options: [string, string][];
}) {
  return (
    <label className="flex h-9 items-center gap-2 rounded-md border border-border px-3">
      <span className="text-muted-foreground">{label}</span>
      <select
        value={value}
        onChange={(e) => onChange(e.target.value)}
        className="bg-transparent font-medium outline-none"
      >
        {options.map(([v, l]) => (
          <option key={v} value={v} className="bg-background">
            {l}
          </option>
        ))}
      </select>
    </label>
  );
}
