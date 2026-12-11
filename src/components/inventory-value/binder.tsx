"use client";

import { useMemo, useState } from "react";
import type {
  InventoryValueResponse,
  ValuedCollection,
} from "@/lib/inventory-value";
import { cn } from "@/lib/utils";
import { useOpenCollection } from "./collection-dialog";
import { useMoney } from "./currency";
import {
  CONFIDENCE,
  type Derived,
  FEW,
  groupBy,
  OTHER,
  SOLID,
  THIN,
} from "./derive";
import { ConfidenceBars, shortName } from "./shared";
import { SpinningNumber } from "./spinning-number";

type GroupKey = "member" | "season" | "class" | "none";
type Sort = "value" | "floor" | "serial";
const PREVIEW = 14;

/**
 * Concept B, "Binder": the collection grid people already know, with a
 * price on every card and a subtotal on every group. Could be a "Show
 * prices" switch on the Objekts tab rather than a page of its own.
 */
export function Binder({
  data,
  d,
  embedded,
}: {
  data: InventoryValueResponse;
  d: Derived;
  /** Inside the Portfolio page: its headline already shows the totals. */
  embedded?: boolean;
}) {
  const { format: usd } = useMoney();
  const [by, setBy] = useState<GroupKey>("member");
  const [sort, setSort] = useState<Sort>("value");
  const [hideUnpriced, setHideUnpriced] = useState(false);
  const [open, setOpen] = useState<Set<string>>(() => new Set());

  const groups = useMemo(() => {
    let rows = data.collections;
    if (hideUnpriced) rows = rows.filter((c) => c.valueUsd !== null);
    const sorted = [...rows].sort((a, b) =>
      sort === "floor"
        ? (b.priceUsd ?? -1) - (a.priceUsd ?? -1)
        : sort === "serial"
          ? Math.min(...a.serials.map((s) => s.serial)) -
            Math.min(...b.serials.map((s) => s.serial))
          : (b.valueUsd ?? -1) - (a.valueUsd ?? -1) ||
            (b.estimateUsd ?? -1) - (a.estimateUsd ?? -1),
    );
    return by === "none"
      ? [
          {
            key: "All objekts",
            valueUsd: d.totalUsd,
            objekts: data.totals.objekts,
            collections: sorted,
          },
        ]
      : groupBy(sorted, (c) => c[by]);
  }, [data, d.totalUsd, by, sort, hideUnpriced]);

  return (
    <div className="space-y-6">
      {/* Summary strip */}
      <section
        className={cn(
          "flex flex-wrap items-end justify-between gap-x-10 gap-y-4",
          !embedded && "border-b border-border pb-5",
        )}
      >
        {!embedded && (
          <>
            <div>
              <p className="text-sm text-muted-foreground">
                {data.nickname}'s inventory value
              </p>
              <p className="text-4xl font-extrabold tracking-[-0.04em] tabular-nums">
                <SpinningNumber value={usd(d.totalUsd)} />
              </p>
            </div>
            <Stat label="From 5+ sellers" value={usd(d.solidUsd)} />
            <Stat
              label="Duplicates"
              value={usd(d.sparesUsd)}
              note={`${d.spareObjekts} spares`}
            />
            <Stat
              label="Not counted"
              value={d.unvaluedObjekts.toLocaleString()}
              note="objekts"
            />
          </>
        )}
        <div className="ml-auto flex flex-wrap items-center gap-2 text-sm">
          <TierLegend />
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
              ["value", "Value"],
              ["floor", "Price each"],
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
                  <PriceCard key={c.collectionId} c={c} />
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

function PriceCard({ c }: { c: ValuedCollection }) {
  const { short: usd } = useMoney();
  const counted = c.valueUsd !== null;
  const estimate = !counted && c.estimateUsd !== null;
  const asking = !counted && c.floorUsd !== null;
  const lowest = c.serials[0];
  const tierColor =
    counted && c.tier !== "unchecked" ? CONFIDENCE[c.tier].color : undefined;
  const openCollection = useOpenCollection();
  return (
    <figure className="group space-y-1.5">
      <button
        type="button"
        onClick={() => openCollection(c)}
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
          style={
            tierColor ? { boxShadow: `0 0 0 2px ${tierColor}` } : undefined
          }
        />
        {c.owned > 1 && (
          <span className="absolute top-1.5 left-1.5 rounded-[3px] bg-black/75 px-1.5 py-0.5 font-mono text-[10px] text-white">
            ×{c.owned}
          </span>
        )}
        <span
          className="absolute right-1.5 bottom-1.5 left-1.5 flex items-center justify-between gap-1 rounded-[4px] border-l-[3px] bg-black/80 px-2 py-1 backdrop-blur-sm"
          style={{ borderLeftColor: tierColor ?? OTHER }}
        >
          <span className="text-sm font-bold tabular-nums text-white">
            {counted
              ? usd(c.priceUsd)
              : estimate
                ? `~${usd(c.expectedUsd)}`
                : asking
                  ? `asks ${usd(c.floorUsd)}`
                  : c.tooRare
                    ? "Too rare"
                    : "No price"}
          </span>
          <ConfidenceBars tier={c.tier} className="text-white" />
        </span>
      </button>
      <figcaption className="text-center text-xs leading-tight">
        <span className="block truncate">{shortName(c)}</span>
        <span className="block text-muted-foreground tabular-nums">
          {estimate
            ? "estimate, not counted"
            : asking || c.tooRare
              ? "not counted"
              : c.adjusted
                ? `asks ${usd(c.floorUsd)}`
                : c.owned > 1 && counted
                  ? `${usd(c.valueUsd)} for ${c.owned}`
                  : lowest
                    ? `${lowest.estimated ? "~" : ""}#${lowest.serial}`
                    : ""}
        </span>
      </figcaption>
    </figure>
  );
}

/** Key for the card colors, so the bars never have to be read. */
function TierLegend() {
  const items: [string, string][] = [
    ["Solid", SOLID],
    ["Thin", THIN],
    ["Unsure", FEW],
    ["Not counted", OTHER],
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

function Stat({
  label,
  value,
  note,
}: {
  label: string;
  value: string;
  note?: string;
}) {
  return (
    <div>
      <p className="text-xs text-muted-foreground">{label}</p>
      <p className="text-xl font-bold tabular-nums">
        <SpinningNumber value={value} />{" "}
        {note && (
          <span className="text-xs font-normal text-muted-foreground">
            {note}
          </span>
        )}
      </p>
    </div>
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
