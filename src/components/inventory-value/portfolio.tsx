"use client";

import { ChevronDownIcon } from "lucide-react";
import { useMemo, useRef, useState } from "react";
import type {
  HistoryRange,
  InventoryValueResponse,
} from "@/lib/inventory-value";
import { cn } from "@/lib/utils";
import { Binder } from "./binder";
import { useOpenCollection } from "./collection-dialog";
import { useMoney } from "./currency";
import { type Derived, type Group, movers, SOLID, THIN } from "./derive";
import {
  ChangeRowGhost,
  ChartGhost,
  HighlightEmpty,
  HighlightGhost,
  LegendGhost,
  MoverRowGhost,
} from "./placeholders";
import {
  ConfidenceBars,
  Delta,
  DOWN,
  InfoTip,
  RangeTabs,
  SLOT,
  shortName,
  Thumb,
  UP,
  useWalletHistory,
  ValueLine,
} from "./shared";
import { SpinningNumber } from "./spinning-number";

/**
 * Concept A, "Portfolio": the value as a headline with how sure it is,
 * how it moved, and what drives it. Reads like a finance app.
 */
export function Portfolio({
  data,
  d,
}: {
  data: InventoryValueResponse;
  d: Derived;
}) {
  const { format: usd, code } = useMoney();
  const [range, setRange] = useState<HistoryRange>("30d");
  const history = useWalletHistory(data.collections, range, data.address);
  const h = history.data;
  // Two lines: what the wallet really had each day, and today's objekts at
  // each day's prices. Without transfers only the second can be drawn.
  const wallet = h?.held?.floorUsd ?? null;
  const today = h?.priceFloorUsd ?? [];
  const heldObjekts = h?.held?.objekts;
  const objekts = (n: number) =>
    `${n.toLocaleString()} objekt${n === 1 ? "" : "s"}`;
  const lines = [
    ...(wallet
      ? [
          {
            ...LINES.wallet,
            data: wallet,
            // How many transferable objekts the wallet held that day.
            sentence: (value: string, i: number) =>
              heldObjekts?.[i] === undefined
                ? LINES.wallet.sentence(value)
                : `${LINES.wallet.sentence(value)} · ${objekts(heldObjekts[i])}`,
          },
        ]
      : []),
    { ...LINES.today, data: today, dashed: wallet !== null },
  ];
  const change = (series: number[]) =>
    series.length > 1 && series[0] > 0
      ? series[series.length - 1] / series[0] - 1
      : null;
  const moved = useMemo(() => movers(data.collections, h), [data, h]);
  const gainers = moved.filter((m) => m.impactUsd > 0).slice(0, 5);
  const losers = moved.filter((m) => m.impactUsd < 0).slice(0, 5);
  const [showAll, setShowAll] = useState(false);
  const openCollection = useOpenCollection();
  const allRef = useRef<HTMLElement>(null);
  const openAll = () => {
    setShowAll(true);
    requestAnimationFrame(() =>
      allRef.current?.scrollIntoView({ behavior: "smooth", block: "start" }),
    );
  };

  return (
    <div className="space-y-6">
      {/* Headline */}
      <section className="grid gap-6 rounded-lg border border-border bg-card p-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.6fr)]">
        <div className="flex flex-col justify-between gap-6">
          <div className="space-y-1">
            <p className="flex items-center gap-1.5 text-sm text-muted-foreground">
              {data.nickname}'s inventory
              <InfoTip label="How the value is worked out">
                <p>
                  At today's lowest asking prices, for objekts with 3+ listings.
                </p>
              </InfoTip>
            </p>
            <p className="text-5xl font-extrabold tracking-[-0.04em] tabular-nums">
              <SpinningNumber value={usd(d.totalUsd)} />
            </p>
          </div>
          <div className="min-h-[5rem] space-y-2">
            <p className="flex items-center gap-1.5 text-sm text-muted-foreground">
              Change in {range}
              <AboutLines both={wallet !== null} />
            </p>
            {h ? (
              <>
                {lines.map((line) => (
                  <ChangeRow
                    key={line.label}
                    line={line}
                    change={change(line.data)}
                  />
                ))}
                {/* One line only (transfers didn't load): hold the second
                    row's height so nothing under it moves. */}
                {lines.length < 2 && (
                  <div aria-hidden className="invisible">
                    <ChangeRowGhost label="Your wallet" />
                  </div>
                )}
              </>
            ) : (
              <>
                <ChangeRowGhost label={LINES.wallet.label} pulse />
                <ChangeRowGhost label={LINES.today.label} pulse />
              </>
            )}
          </div>
          {/* Always three rows, loading or not, so the panel keeps its
              height from the skeleton through to the end. */}
          <ul className="space-y-3">
            {!h ? (
              <HighlightGhost label="Biggest price drop" pulse />
            ) : losers[0] ? (
              <Highlight
                label="Biggest price drop"
                c={losers[0].collection}
                value={`−${usd(Math.abs(losers[0].impactUsd))}`}
                color={DOWN}
              />
            ) : (
              <HighlightEmpty
                label="Biggest price drop"
                note={`No price drops in ${range}`}
              />
            )}
            {!h ? (
              <HighlightGhost label="Biggest price rise" pulse />
            ) : gainers[0] ? (
              <Highlight
                label="Biggest price rise"
                c={gainers[0].collection}
                value={`+${usd(gainers[0].impactUsd)}`}
                color={UP}
              />
            ) : (
              <HighlightEmpty
                label="Biggest price rise"
                note={`No price rises in ${range}`}
              />
            )}
            {d.priciest[0] ? (
              <Highlight
                label="Priciest objekt"
                c={d.priciest[0]}
                value={usd(d.priciest[0].priceUsd ?? 0)}
              />
            ) : (
              <HighlightEmpty
                label="Priciest objekt"
                note="Nothing priced yet"
              />
            )}
          </ul>
          <div className="space-y-3">
            <SureBar d={d} />
          </div>
        </div>
        <div className="min-w-0 space-y-3">
          <div className="flex items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-sm text-muted-foreground">
              {h ? (
                <>
                  {lines.map((line) => (
                    <LegendKey
                      key={line.label}
                      color={line.color}
                      label={line.label}
                      dashed={line.dashed}
                    />
                  ))}
                  <AboutLines
                    both={wallet !== null}
                    currency={code !== "USD"}
                  />
                </>
              ) : (
                <LegendGhost pulse />
              )}
            </div>
            <RangeTabs value={range} onChange={setRange} />
          </div>
          {h ? (
            <ValueLine dates={h.dates} lines={lines} />
          ) : history.error ? (
            <div className="flex h-[260px] items-center justify-center text-sm text-muted-foreground">
              {history.error}
            </div>
          ) : (
            <ChartGhost pulse />
          )}
        </div>
      </section>

      {/* Tiles */}
      <section className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Tile
          label="Objekts counted"
          value={`${d.valuedObjekts.toLocaleString()}`}
          note={`of ${data.totals.objekts.toLocaleString()} transferable`}
        />
        <Tile
          label="Duplicates worth"
          value={usd(d.sparesUsd)}
          note={`${d.spareObjekts.toLocaleString()} spare copies you could trade`}
        />
        <Tile
          label="Top 10 objekts"
          value={`${Math.round(d.top10Share * 100)}%`}
          note="of the total value"
        />
        <Tile
          label="Not counted"
          value={(d.fewListingsObjekts + d.unvaluedObjekts).toLocaleString()}
          note="objekts left out"
          info={
            <>
              <p>
                {d.fewListingsObjekts.toLocaleString()} with only 1–2 listings
              </p>
              <p>{d.unvaluedObjekts.toLocaleString()} nobody's selling</p>
              <p>
                {data.totals.excludedUntransferable.toLocaleString()}{" "}
                non-transferable, left out entirely
              </p>
            </>
          }
        />
      </section>

      <section className="grid gap-6 lg:grid-cols-2">
        {/* Most valuable */}
        <Panel title="Most valuable">
          <ul className="divide-y divide-border">
            {d.top.slice(0, 8).map((c, i) => (
              <li key={c.collectionId} className="py-1">
                <button
                  type="button"
                  onClick={() => openCollection(c)}
                  className="-mx-2 flex w-[calc(100%+1rem)] items-center gap-3 px-2 py-1 rounded-md text-left transition-colors hover:bg-muted/50 focus-visible:bg-muted/50 focus-visible:outline-none"
                >
                  <span className="w-4 text-right text-xs text-muted-foreground tabular-nums">
                    {i + 1}
                  </span>
                  <Thumb c={c} className="w-9" />
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-medium">
                      {shortName(c)}
                    </p>
                    <p className="flex items-center gap-2 text-xs text-muted-foreground">
                      {c.class}
                      <ConfidenceBars tier={c.tier} withLabel />
                    </p>
                  </div>
                  <div className="text-right">
                    <p className="text-sm font-semibold tabular-nums">
                      {usd(c.valueUsd)}
                    </p>
                    {(c.owned > 1 || c.capped) && (
                      <p className="text-xs text-muted-foreground tabular-nums">
                        {c.owned > 1 && `${c.owned} × ${usd(c.priceUsd)}`}
                        {c.capped && ` · held from ${usd(c.floorUsd)}`}
                      </p>
                    )}
                  </div>
                </button>
              </li>
            ))}
          </ul>
          <button
            type="button"
            onClick={openAll}
            className="mt-2 w-full rounded-md border border-border py-2 text-sm text-muted-foreground hover:text-foreground"
          >
            See prices for all {data.totals.collections.toLocaleString()}{" "}
            collections
          </button>
        </Panel>

        {/* Movers */}
        <Panel
          title={`Biggest moves, ${range}`}
          info={h ? "Price changes × your copies." : undefined}
        >
          {!h ? (
            <div className="grid gap-4 sm:grid-cols-2">
              {["Up", "Down"].map((title) => (
                <div key={title}>
                  <p className="mb-1 text-xs font-medium text-muted-foreground">
                    {title}
                  </p>
                  <ul className="space-y-2">
                    {[0, 1, 2].map((i) => (
                      <MoverRowGhost key={i} pulse />
                    ))}
                  </ul>
                </div>
              ))}
            </div>
          ) : gainers.length + losers.length === 0 ? (
            <p className="py-6 text-sm text-muted-foreground">
              No price changes in this range.
            </p>
          ) : (
            <div className="grid gap-4 sm:grid-cols-2">
              <MoverList title="Up" items={gainers} color={UP} />
              <MoverList title="Down" items={losers} color={DOWN} />
            </div>
          )}
        </Panel>
      </section>

      <section className="grid gap-6 lg:grid-cols-2">
        <Panel title="By member">
          <GroupBars groups={d.members} total={d.totalUsd} />
        </Panel>
        <Panel title="By season">
          <GroupBars groups={d.seasons} total={d.totalUsd} />
        </Panel>
      </section>

      {/* Every objekt with its price: the binder view, collapsed by default */}
      <section
        ref={allRef}
        className="scroll-mt-6 rounded-lg border border-border bg-card"
      >
        <button
          type="button"
          aria-expanded={showAll}
          onClick={() => setShowAll((v) => !v)}
          className="flex w-full items-center justify-between gap-3 p-5 text-left"
        >
          <span>
            <span className="font-bold tracking-[-0.02em]">All objekts</span>{" "}
            <span className="text-sm text-muted-foreground">
              {data.totals.objekts.toLocaleString()} objekts in{" "}
              {data.totals.collections.toLocaleString()} collections, each with
              its price
            </span>
          </span>
          <span className="flex items-center gap-2 text-sm text-muted-foreground">
            {showAll ? "Hide" : "Show"}
            <ChevronDownIcon
              className={cn(
                "size-4 transition-transform",
                showAll && "rotate-180",
              )}
            />
          </span>
        </button>
        {showAll && (
          <div className="border-t border-border p-5">
            <Binder data={data} d={d} embedded />
          </div>
        )}
      </section>

      {!showAll && (d.fewListings.length > 0 || d.unvalued.length > 0) && (
        <Panel
          title="Not counted"
          info="Left out of the total so one seller's price can't set it."
        >
          {d.fewListings.length > 0 && (
            <>
              <p className="mb-2 text-xs text-muted-foreground">
                Only 1–2 listings: here's what they ask, not counted
              </p>
              <ul className="mb-5 grid gap-x-6 gap-y-2 sm:grid-cols-2 lg:grid-cols-3">
                {d.fewListings.slice(0, 9).map((c) => (
                  <li key={c.collectionId}>
                    <button
                      type="button"
                      onClick={() => openCollection(c)}
                      className="-mx-1 flex w-[calc(100%+0.5rem)] items-center gap-2 p-1 rounded-md text-left transition-colors hover:bg-muted/50 focus-visible:bg-muted/50 focus-visible:outline-none"
                    >
                      <Thumb c={c} className="w-7" />
                      <span className="min-w-0 flex-1 truncate text-sm">
                        {shortName(c)}
                      </span>
                      <span className="text-xs text-muted-foreground tabular-nums">
                        asks {usd(c.floorUsd)} · {c.listings}{" "}
                        {c.listings === 1 ? "listing" : "listings"}
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            </>
          )}
          {d.unvalued.length > 0 && (
            <>
              <p className="mb-2 text-xs text-muted-foreground">
                Nobody is selling these, or only without a price
              </p>
              <div className="grid grid-cols-8 gap-2 sm:grid-cols-12 lg:grid-cols-16">
                {d.unvalued.slice(0, 32).map((c) => (
                  <button
                    type="button"
                    key={c.collectionId}
                    title={shortName(c)}
                    onClick={() => openCollection(c)}
                    className="rounded-[3px] focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
                  >
                    <Thumb
                      c={c}
                      className="w-full opacity-50 grayscale transition hover:opacity-100 hover:grayscale-0"
                    />
                  </button>
                ))}
              </div>
            </>
          )}
        </Panel>
      )}
    </div>
  );
}

/** How much of the total rests on 2+ sellers vs one person's asking price. */
/** One objekt worth knowing about, under the headline. */
// Short labels for the legend and change rows; the tooltip says each day's
// value as a sentence.
const LINES = {
  wallet: {
    label: "Your wallet",
    color: SLOT[0],
    dashed: false,
    sentence: (value: string) => `Your wallet: ${value}`,
  },
  today: {
    label: "Current collection",
    color: SLOT[1],
    dashed: false,
    sentence: (value: string) => `Current collection: ${value}`,
  },
};

/** What the two lines mean; shown by the change rows and the legend. */
function AboutLines({
  both,
  currency,
}: {
  /** False when transfers didn't load and only one line is drawn. */
  both: boolean;
  /** Add the note about converting at today's rate. */
  currency?: boolean;
}) {
  return (
    <InfoTip label="What the lines mean">
      {both && (
        <p>
          <strong>Your wallet</strong>: the transferable objekts you actually
          had each day, at that day's prices. Sending or receiving objekts moves
          it.
        </p>
      )}
      <p>
        <strong>Current collection</strong>: what the transferable objekts you
        have now would have been worth each day, as if you'd had them all along.
        Only price changes move it.
      </p>
      {both && <p>The gap between them comes from your trades.</p>}
      {!both && (
        <p>Couldn't load your transfers, so only this line is shown.</p>
      )}
      {currency && (
        <p>
          Every day is converted at today's rate, so exchange rate swings don't
          move the lines.
        </p>
      )}
    </InfoTip>
  );
}

function LegendKey({
  color,
  label,
  dashed,
}: {
  color: string;
  label: string;
  dashed?: boolean;
}) {
  return (
    <span className="flex items-center gap-1.5">
      <span
        className="w-5 shrink-0 border-t-2"
        style={{ borderColor: color, borderStyle: dashed ? "dashed" : "solid" }}
      />
      {label}
    </span>
  );
}

function ChangeRow({
  line,
  change,
}: {
  line: { label: string; color: string; dashed?: boolean; data: number[] };
  change: number | null;
}) {
  const { format: usd } = useMoney();
  const { data } = line;
  const diff = data.length > 1 ? data[data.length - 1] - data[0] : null;
  return (
    <div className="flex items-baseline justify-between gap-3 text-base">
      <span className="text-muted-foreground">
        <LegendKey color={line.color} label={line.label} dashed={line.dashed} />
      </span>
      <span className="flex items-baseline gap-2">
        <Delta
          value={diff === null ? null : change}
          className="text-lg font-semibold"
        />
        {diff !== null && (
          <span className="text-muted-foreground tabular-nums">
            {diff < 0 ? "−" : "+"}
            {usd(Math.abs(diff))}
          </span>
        )}
      </span>
    </div>
  );
}

function Highlight({
  label,
  c,
  value,
  color,
}: {
  label: string;
  c: Derived["priciest"][number];
  value: string;
  color?: string;
}) {
  const openCollection = useOpenCollection();
  return (
    <li>
      <button
        type="button"
        onClick={() => openCollection(c)}
        className="-mx-2 flex w-[calc(100%+1rem)] items-center gap-3 rounded-md px-2 py-1 text-left transition-colors hover:bg-muted/50 focus-visible:bg-muted/50 focus-visible:outline-none"
      >
        <Thumb c={c} className="w-8" />
        <span className="min-w-0 flex-1">
          <span className="block text-xs text-muted-foreground">{label}</span>
          <span className="block truncate text-sm">{shortName(c)}</span>
        </span>
        <span className="text-sm font-semibold tabular-nums" style={{ color }}>
          {value}
        </span>
      </button>
    </li>
  );
}

function SureBar({ d }: { d: Derived }) {
  const { format: usd } = useMoney();
  const solid = d.totalUsd > 0 ? d.solidUsd / d.totalUsd : 0;
  return (
    <div className="space-y-1.5">
      <div className="flex h-2 gap-[2px] overflow-hidden rounded-full">
        <div style={{ width: `${solid * 100}%`, backgroundColor: SOLID }} />
        <div className="flex-1" style={{ backgroundColor: THIN }} />
      </div>
      <p className="flex items-center gap-1.5 text-xs text-muted-foreground">
        <span className="font-medium" style={{ color: SOLID }}>
          {usd(d.solidUsd)} solid
        </span>
        ·
        <span className="font-medium" style={{ color: THIN }}>
          {usd(d.thinUsd)} thin
        </span>
        <InfoTip label="About solid and thin">
          <p>
            <span style={{ color: SOLID }}>Solid</span>: 5+ listings.{" "}
            <span style={{ color: THIN }}>Thin</span>: 3–4 listings.
          </p>
          {d.fewListingsObjekts > 0 && (
            <p>
              Not counted: {d.fewListingsObjekts.toLocaleString()} objekts with
              only 1–2 listings, asking {usd(d.notCountedUsd)} together.
            </p>
          )}
          {d.capped.length > 0 && (
            <p>
              {d.capped.length} price{d.capped.length === 1 ? "" : "s"} held to
              20× what similar objekts sell for.
            </p>
          )}
        </InfoTip>
      </p>
    </div>
  );
}

function Tile({
  label,
  value,
  note,
  info,
}: {
  label: string;
  value: string;
  note: string;
  info?: React.ReactNode;
}) {
  return (
    <div className="rounded-lg border border-border bg-card p-4">
      <p className="flex items-center gap-1.5 text-xs text-muted-foreground">
        {label}
        {info && <InfoTip label={`About ${label}`}>{info}</InfoTip>}
      </p>
      <p className="mt-1 text-2xl font-bold tracking-[-0.03em] tabular-nums">
        <SpinningNumber value={value} />
      </p>
      <p className="mt-1 text-xs text-muted-foreground">{note}</p>
    </div>
  );
}

export function Panel({
  title,
  info,
  children,
  className,
}: {
  title: string;
  info?: string;
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <section
      className={cn("rounded-lg border border-border bg-card p-5", className)}
    >
      <h2 className="mb-3 flex items-center gap-1.5 font-bold tracking-[-0.02em]">
        {title}
        {info && (
          <InfoTip label={`About ${title}`}>
            <p>{info}</p>
          </InfoTip>
        )}
      </h2>
      {children}
    </section>
  );
}

function MoverList({
  title,
  items,
  color,
}: {
  title: string;
  items: ReturnType<typeof movers>;
  color: string;
}) {
  const { format: usd } = useMoney();
  const openCollection = useOpenCollection();
  return (
    <div>
      <p className="mb-1 text-xs font-medium text-muted-foreground">{title}</p>
      {items.length === 0 ? (
        <p className="py-2 text-xs text-muted-foreground">None</p>
      ) : (
        <ul className="space-y-2">
          {items.map((m) => (
            <li key={m.collection.collectionId}>
              <button
                type="button"
                onClick={() => openCollection(m.collection)}
                className="-mx-1 flex w-[calc(100%+0.5rem)] items-center gap-2 p-1 rounded-md text-left transition-colors hover:bg-muted/50 focus-visible:bg-muted/50 focus-visible:outline-none"
              >
                <Thumb c={m.collection} className="w-7" />
                <div className="min-w-0 flex-1">
                  <p className="truncate text-xs font-medium">
                    {shortName(m.collection)}
                  </p>
                  <p className="text-xs text-muted-foreground tabular-nums">
                    {usd(m.fromUsd)} → {usd(m.toUsd)}
                  </p>
                </div>
                <p
                  className="text-xs font-semibold tabular-nums"
                  style={{ color }}
                >
                  {m.impactUsd > 0 ? "+" : "−"}
                  {usd(Math.abs(m.impactUsd))}
                </p>
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function GroupBars({ groups, total }: { groups: Group[]; total: number }) {
  const shown = groups.slice(0, 8);
  const max = Math.max(...shown.map((g) => g.valueUsd), 1);
  const rest = groups.slice(8);
  const restValue = rest.reduce((s, g) => s + g.valueUsd, 0);
  return (
    <ul className="space-y-2">
      {shown.map((g) => (
        <BarRow
          key={g.key}
          label={g.key}
          value={g.valueUsd}
          share={total > 0 ? g.valueUsd / total : 0}
          width={g.valueUsd / max}
          note={`${g.objekts} objekts`}
        />
      ))}
      {rest.length > 0 && (
        <BarRow
          label={`${rest.length} more`}
          value={restValue}
          share={total > 0 ? restValue / total : 0}
          width={restValue / max}
          note={`${rest.reduce((s, g) => s + g.objekts, 0)} objekts`}
          muted
        />
      )}
    </ul>
  );
}

function BarRow({
  label,
  value,
  share,
  width,
  note,
  muted,
}: {
  label: string;
  value: number;
  share: number;
  width: number;
  note: string;
  muted?: boolean;
}) {
  const { format: usd } = useMoney();
  return (
    <li
      className="grid grid-cols-[6.5rem_minmax(0,1fr)_4.5rem] items-center gap-3 text-sm"
      title={`${label}: ${usd(value)} · ${note}`}
    >
      <span className={cn("truncate", muted && "text-muted-foreground")}>
        {label}
      </span>
      <span className="h-2 rounded-r-[4px] bg-muted">
        <span
          className="block h-full rounded-r-[4px]"
          style={{
            width: `${Math.max(width * 100, 1)}%`,
            backgroundColor: muted ? "#6b6b6b" : SLOT[0],
          }}
        />
      </span>
      <span className="text-right tabular-nums">
        {usd(value)}{" "}
        <span className="text-xs text-muted-foreground">
          {Math.round(share * 100)}%
        </span>
      </span>
    </li>
  );
}
