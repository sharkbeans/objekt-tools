"use client";

import {
  ArrowLeftRightIcon,
  BanIcon,
  ChevronDownIcon,
  CircleDashedIcon,
  GemIcon,
  LockIcon,
  TagIcon,
  TriangleAlertIcon,
} from "lucide-react";
import { useMemo, useRef, useState } from "react";
import type {
  HistoryRange,
  InventoryValueResponse,
} from "@/lib/inventory-value";
import { cn } from "@/lib/utils";
import { Binder } from "./binder";
import { useOpenCollection } from "./collection-dialog";
import { CurrencyMenu, useMoney } from "./currency";
import {
  type Derived,
  FEW,
  type Group,
  type Mover,
  movers,
  OTHER,
  SOLID,
  THIN,
} from "./derive";
import { LinesDiagram } from "./lines-diagram";
import {
  ChangeRowGhost,
  ChartGhost,
  HighlightEmpty,
  HighlightGhost,
  LegendKeys,
  MoverRowGhost,
} from "./placeholders";
import {
  ConfidenceBars,
  Delta,
  DOWN,
  historyNote,
  InfoTip,
  LegendKey,
  LINE_KEYS,
  LineSwatch,
  RangeTabs,
  SLOT,
  shortName,
  Thumb,
  TipRow,
  TipRows,
  UP,
  useWalletHistory,
  ValueLine,
} from "./shared";
import { SpinningNumber } from "./spinning-number";

/** What loading the chart does, in order: getWalletHistory's steps. */
const HISTORY_STATES = [
  "Loading price history…",
  "Reading wallet transfers…",
  "Drawing the chart…",
];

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
  const { format: usd, each, symbol, code } = useMoney();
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
  // How a mover's figure adds up: "186 × $10 → $2.50".
  const moverNote = (m: Mover) =>
    `${m.collection.owned > 1 ? `${m.collection.owned.toLocaleString()} × ` : ""}${each(m.fromUsd)} → ${each(m.toUsd)}`;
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
                <TipRows>
                  <TipRow mark={<TagIcon className="size-3.5" />}>
                    Each objekt at its lowest asking price today
                  </TipRow>
                  <TipRow mark={<ConfidenceBars tier="few" />}>
                    With fewer than 5 sellers, it's pulled toward what similar
                    objekts ask, so one seller can't inflate it
                  </TipRow>
                </TipRows>
              </InfoTip>
            </p>
            <div className="flex flex-wrap items-baseline gap-x-2">
              <p
                className="font-extrabold tracking-[-0.04em] tabular-nums"
                // 3rem, shrinking on narrow screens with the total's length
                // so long ones (₩126,063,901) still fit beside the code.
                style={{
                  fontSize: `clamp(1.5rem, ${Math.min(12, 84 / symbol(d.totalUsd).length).toFixed(2)}vw, 3rem)`,
                }}
              >
                <SpinningNumber value={symbol(d.totalUsd)} />
              </p>
              <CurrencyMenu className="text-xl font-semibold" />
            </div>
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
                    <ChangeRowGhost line="wallet" />
                  </div>
                )}
              </>
            ) : (
              <>
                <ChangeRowGhost line="wallet" pulse />
                <ChangeRowGhost line="today" pulse />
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
                note={moverNote(losers[0])}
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
                note={moverNote(gainers[0])}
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
                label="Most expensive"
                c={d.priciest[0]}
                value={usd(d.priciest[0].priceUsd ?? 0)}
              />
            ) : (
              <HighlightEmpty
                label="Most expensive"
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
                <LegendKeys />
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
            <ChartGhost status={HISTORY_STATES} pulse />
          )}
          <p className="min-h-4 text-xs text-muted-foreground">
            {historyNote(data.collections, d.totalUsd)}
          </p>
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
          note={`${d.spareObjekts.toLocaleString()} spare copies`}
        />
        <Tile
          label="Top 10 objekts"
          value={`${Math.round(d.top10Share * 100)}%`}
          note="of the total value"
        />
        <Tile
          label="Not counted"
          value={d.unvaluedObjekts.toLocaleString()}
          note={
            d.estimatedUsd > 0
              ? `objekts, worth about ${usd(d.estimatedUsd)} more`
              : "objekts left out"
          }
          info={
            <TipRows>
              <TipRow mark={<BanIcon className="size-3.5" />}>
                <strong>{d.unvaluedObjekts.toLocaleString()}</strong> nobody
                asks a price for, estimated from similar objekts
              </TipRow>
              {d.tooRareObjekts > 0 && (
                <TipRow mark={<GemIcon className="size-3.5" />}>
                  <strong>{d.tooRareObjekts.toLocaleString()}</strong> of them
                  too rare to estimate: under 100 copies exist
                </TipRow>
              )}
              <TipRow mark={<LockIcon className="size-3.5" />}>
                <strong>
                  {data.totals.excludedUntransferable.toLocaleString()}
                </strong>{" "}
                non-transferable
              </TipRow>
            </TipRows>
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
                    {(c.owned > 1 || c.adjusted) && (
                      <p className="text-xs text-muted-foreground tabular-nums">
                        {[
                          c.owned > 1 && `${c.owned} × ${usd(c.priceUsd)}`,
                          c.adjusted && `asks ${usd(c.floorUsd)}`,
                        ]
                          .filter(Boolean)
                          .join(" · ")}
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
          info={h ? "Price changes × your copies" : undefined}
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
              {data.totals.collections.toLocaleString()} collections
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

      {!showAll && d.unvalued.length > 0 && (
        <Panel title="Not counted" info="No asking price, so not in the total">
          <div className="grid grid-cols-8 gap-2 sm:grid-cols-12 lg:grid-cols-16">
            {d.unvalued.slice(0, 32).map((c) => (
              <button
                type="button"
                key={c.collectionId}
                title={
                  c.estimateUsd !== null
                    ? `${shortName(c)}, about ${usd(c.expectedUsd)}`
                    : c.tooRare
                      ? `${shortName(c)}, too rare to estimate`
                      : shortName(c)
                }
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
        </Panel>
      )}
    </div>
  );
}

/** One objekt worth knowing about, under the headline. */
// Short labels for the legend and change rows; the tooltip says each day's
// value as a sentence.
const LINES = {
  wallet: {
    ...LINE_KEYS.wallet,
    dashed: false,
    sentence: (value: string) => `Your wallet: ${value}`,
  },
  today: {
    ...LINE_KEYS.today,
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
    <InfoTip label="What the lines mean" wide={both}>
      {both && (
        <LinesDiagram
          wallet={LINES.wallet.color}
          collection={LINES.today.color}
        />
      )}
      <TipRows>
        {both && (
          <TipRow mark={<LineSwatch color={LINES.wallet.color} />}>
            <strong>Your wallet</strong>: what you held each day. Moves with
            prices and trades.
          </TipRow>
        )}
        <TipRow mark={<LineSwatch color={LINES.today.color} dashed={both} />}>
          <strong>Current collection</strong>: what you own now, at each day's
          prices. Moves with prices only.
        </TipRow>
        {both && (
          <TipRow
            mark={
              <span
                className="size-2.5 rounded-[2px] opacity-30"
                style={{ backgroundColor: LINES.wallet.color }}
              />
            }
          >
            The gap between them is your trades.
          </TipRow>
        )}
        {!both && (
          <TipRow mark={<TriangleAlertIcon className="size-3.5" />}>
            Your transfers didn't load, so your wallet's line is missing.
          </TipRow>
        )}
        {currency && (
          <TipRow mark={<ArrowLeftRightIcon className="size-3.5" />}>
            Uses today's exchange rate throughout
          </TipRow>
        )}
      </TipRows>
    </InfoTip>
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
  note,
  value,
  color,
}: {
  label: string;
  c: Derived["priciest"][number];
  /** A second line under the name, e.g. how a mover's figure adds up. */
  note?: string;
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
        <span className="text-right">
          <span
            className="block text-sm font-semibold tabular-nums"
            style={{ color }}
          >
            {value}
          </span>
          {note && (
            <span className="block text-xs text-muted-foreground tabular-nums">
              <span className="max-sm:hidden">{note}</span>
              <span className="sm:hidden">
                {c.owned.toLocaleString()} {c.owned === 1 ? "copy" : "copies"}
              </span>
            </span>
          )}
        </span>
      </button>
    </li>
  );
}

/** How much of the total rests on many sellers, few, or nobody checked. */
function SureBar({ d }: { d: Derived }) {
  const { short: usd } = useMoney();
  const share = (part: number) =>
    d.totalUsd > 0 ? `${(part / d.totalUsd) * 100}%` : "0%";
  return (
    <div className="space-y-1.5">
      <div className="flex items-center gap-2">
        <div className="flex h-2 min-w-0 flex-1 gap-[2px] overflow-hidden rounded-full">
          <div style={{ width: share(d.solidUsd), backgroundColor: SOLID }} />
          <div style={{ width: share(d.thinUsd), backgroundColor: THIN }} />
          <div style={{ width: share(d.fewUsd), backgroundColor: FEW }} />
          <div className="flex-1" style={{ backgroundColor: OTHER }} />
        </div>
        <InfoTip label="About solid, thin and unsure">
          <TipRows>
            <TipRow mark={<ConfidenceBars tier="liquid" />}>
              <strong style={{ color: SOLID }}>Solid</strong>: 5+ sellers
            </TipRow>
            <TipRow mark={<ConfidenceBars tier="thin" />}>
              <strong style={{ color: THIN }}>Thin</strong>: 3–4 sellers
            </TipRow>
            <TipRow mark={<ConfidenceBars tier="few" />}>
              <strong style={{ color: FEW }}>Unsure</strong>: 1–2 sellers
            </TipRow>
            {d.uncheckedUsd > 0 && (
              <TipRow mark={<CircleDashedIcon className="size-3.5" />}>
                <strong>{usd(d.uncheckedUsd)}</strong> just listed, sellers not
                checked yet
              </TipRow>
            )}
          </TipRows>
        </InfoTip>
      </div>
      <p className="flex flex-wrap items-center gap-x-3 whitespace-nowrap text-xs text-muted-foreground">
        <span className="font-medium" style={{ color: SOLID }}>
          {usd(d.solidUsd)} solid
        </span>
        <span className="font-medium" style={{ color: THIN }}>
          {usd(d.thinUsd)} thin
        </span>
        <span className="font-medium" style={{ color: FEW }}>
          {usd(d.fewUsd)} unsure
        </span>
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
  const { format: usd, each } = useMoney();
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
                    {each(m.fromUsd)} → {each(m.toUsd)}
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
