"use client";

import {
  BarElement,
  CategoryScale,
  Chart as ChartJS,
  type ChartOptions,
  Filler,
  Legend,
  LinearScale,
  LineElement,
  PointElement,
  Tooltip,
} from "chart.js";
import { useCallback, useEffect, useMemo, useState } from "react";
import { Bar, Line } from "react-chartjs-2";
import { Button } from "@/components/ui/button";
import type {
  HistoryRange,
  PricedTier,
  ValuedCollection,
  WalletHistoryResponse,
} from "@/lib/dev/inventory-value";

ChartJS.register(
  BarElement,
  CategoryScale,
  Filler,
  Legend,
  LinearScale,
  LineElement,
  PointElement,
  Tooltip,
);

// The app is always dark: dark steps of the reference categorical palette,
// in fixed slot order (blue, orange, aqua), one per priced tier.
export const SERIES: Record<PricedTier, string> = {
  liquid: "#338ced",
  thin: "#e76624",
  few: "#00a888",
};
const TIER_LABEL: Record<PricedTier, string> = {
  liquid: "Liquid",
  thin: "Thin",
  few: "Few (not counted)",
};
const TEXT_PRIMARY = "#efefef";
const TEXT_SECONDARY = "#9c9c9c";
const GRID = "rgba(255,255,255,0.08)";
const SURFACE = "#191919";

type View = "breakdown" | "history";
type GroupBy = "member" | "season" | "class" | "tier";
type Metric = "value" | "objekts" | "collections";
const TOP_N = 15;

const usd = (n: number) =>
  n.toLocaleString(undefined, {
    style: "currency",
    currency: "USD",
    maximumFractionDigits: Math.abs(n) < 10 ? 2 : 0,
  });

function groupKey(c: ValuedCollection, by: GroupBy): string {
  if (by === "tier") return c.tier;
  return c[by];
}

export function ValueChart({
  collections,
  onPickGroup,
}: {
  /** The collections the page currently shows (tier chips and search applied). */
  collections: ValuedCollection[];
  /** Clicking a bar narrows the table to that group. */
  onPickGroup: (by: GroupBy, key: string) => void;
}) {
  const [view, setView] = useState<View>("history");
  const [groupBy, setGroupBy] = useState<GroupBy>("member");
  const [metric, setMetric] = useState<Metric>("value");

  return (
    <div className="space-y-3 rounded-md border p-3">
      <div className="flex flex-wrap items-center gap-3 text-sm">
        <Segmented
          value={view}
          onChange={setView}
          options={[
            ["history", "Over time"],
            ["breakdown", "Breakdown"],
          ]}
        />
        {view === "breakdown" && (
          <>
            <Select
              label="Group by"
              value={groupBy}
              onChange={setGroupBy}
              options={[
                ["member", "Member"],
                ["season", "Season"],
                ["class", "Class"],
                ["tier", "Tier"],
              ]}
            />
            <Select
              label="Metric"
              value={metric}
              onChange={setMetric}
              options={[
                ["value", "Value (floor × copies)"],
                ["objekts", "Objekts"],
                ["collections", "Collections"],
              ]}
            />
          </>
        )}
      </div>
      {view === "breakdown" ? (
        <Breakdown
          collections={collections}
          groupBy={groupBy}
          metric={metric}
          onPick={(key) => onPickGroup(groupBy, key)}
        />
      ) : (
        <History collections={collections} />
      )}
    </div>
  );
}

function Breakdown({
  collections,
  groupBy,
  metric,
  onPick,
}: {
  collections: ValuedCollection[];
  groupBy: GroupBy;
  metric: Metric;
  onPick: (key: string) => void;
}) {
  const groups = useMemo(() => {
    const totals = new Map<string, number>();
    for (const c of collections) {
      const amount =
        metric === "value"
          ? (c.naiveValueUsd ?? 0)
          : metric === "objekts"
            ? c.owned
            : 1;
      const key = groupKey(c, groupBy);
      totals.set(key, (totals.get(key) ?? 0) + amount);
    }
    const sorted = [...totals.entries()].sort((a, b) => b[1] - a[1]);
    if (sorted.length <= TOP_N) return { shown: sorted, other: null };
    const rest = sorted.slice(TOP_N);
    return {
      shown: sorted.slice(0, TOP_N),
      other: {
        count: rest.length,
        total: rest.reduce((sum, [, v]) => sum + v, 0),
      },
    };
  }, [collections, groupBy, metric]);

  if (collections.length === 0) {
    return <Empty>Nothing to chart with the current filters.</Empty>;
  }

  const labels = groups.shown.map(([key]) => key);
  const values = groups.shown.map(([, v]) => v);
  if (groups.other) {
    labels.push(`Other (${groups.other.count})`);
    values.push(groups.other.total);
  }
  const format = (v: number) =>
    metric === "value" ? usd(v) : v.toLocaleString();

  const options: ChartOptions<"bar"> = {
    indexAxis: "y",
    maintainAspectRatio: false,
    animation: { duration: 200 },
    onClick: (_event, elements) => {
      const index = elements[0]?.index;
      if (index !== undefined && index < groups.shown.length) {
        onPick(groups.shown[index][0]);
      }
    },
    onHover: (event, elements) => {
      const target = event.native?.target as HTMLElement | undefined;
      if (target)
        target.style.cursor =
          elements[0] && elements[0].index < groups.shown.length
            ? "pointer"
            : "default";
    },
    plugins: {
      legend: { display: false },
      tooltip: {
        ...tooltipStyle,
        callbacks: {
          label: (ctx) => ` ${format(ctx.parsed.x ?? 0)}`,
          footer: (items) =>
            items[0] && items[0].dataIndex < groups.shown.length
              ? "Click to filter the table"
              : "",
        },
      },
    },
    scales: {
      x: {
        beginAtZero: true,
        grid: { color: GRID },
        border: { display: false },
        ticks: {
          color: TEXT_SECONDARY,
          callback: (v) => format(Number(v)),
        },
      },
      y: {
        grid: { display: false },
        border: { display: false },
        ticks: { color: TEXT_PRIMARY, autoSkip: false },
      },
    },
  };

  return (
    <div style={{ height: Math.max(160, labels.length * 28 + 40) }}>
      <Bar
        options={options}
        data={{
          labels,
          datasets: [
            {
              data: values,
              backgroundColor: SERIES.liquid,
              borderRadius: 4,
              borderSkipped: "start",
              barPercentage: 0.8,
              categoryPercentage: 0.9,
            },
          ],
        }}
      />
    </div>
  );
}

// Loads on its own for the wallet's most valuable collections only, so a
// whale wallet doesn't fire thousands of objekt.top requests by surprise;
// "Load all" takes the rest.
const AUTO_LOAD_LIMIT = 300;
const NEUTRAL = "#6b6b6b";

function History({ collections }: { collections: ValuedCollection[] }) {
  const [range, setRange] = useState<HistoryRange>("all");
  const [mode, setMode] = useState<"lines" | "tiers">("lines");
  const [basis, setBasis] = useState<"floorUsd" | "medianUsd">("floorUsd");
  const [tiers, setTiers] = useState<Set<PricedTier>>(
    () => new Set<PricedTier>(["liquid", "thin", "few"]),
  );
  const [data, setData] = useState<WalletHistoryResponse | null>(null);
  const [loadedFor, setLoadedFor] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [full, setFull] = useState(false);

  // Priced collections, most valuable first.
  const priced = useMemo(
    () =>
      collections
        .flatMap((c) =>
          c.slug &&
          (c.tier === "liquid" || c.tier === "thin" || c.tier === "few")
            ? [
                {
                  slug: c.slug,
                  owned: c.owned,
                  tier: c.tier,
                  value: c.naiveValueUsd ?? 0,
                },
              ]
            : [],
        )
        .sort((a, b) => b.value - a.value),
    [collections],
  );
  const capped = !full && priced.length > AUTO_LOAD_LIMIT;
  const items = useMemo(
    () =>
      (capped ? priced.slice(0, AUTO_LOAD_LIMIT) : priced).map(
        ({ slug, owned, tier }) => ({ slug, owned, tier }),
      ),
    [priced, capped],
  );
  const valueShare = useMemo(() => {
    const total = priced.reduce((sum, i) => sum + i.value, 0);
    const shown = priced
      .slice(0, items.length)
      .reduce((sum, i) => sum + i.value, 0);
    return total > 0 ? shown / total : 1;
  }, [priced, items.length]);
  const requestKey = `${range}|${items.map((i) => `${i.slug}:${i.owned}`).join(",")}`;

  const load = useCallback(
    async (signal?: AbortSignal) => {
      setLoading(true);
      setError(null);
      try {
        const response = await fetch("/api/dev/inventory-value/history", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ range, items }),
          signal,
        });
        const body = await response.json();
        if (!response.ok) throw new Error(body.error ?? response.statusText);
        setData(body as WalletHistoryResponse);
        setLoadedFor(requestKey);
      } catch (e) {
        if (signal?.aborted) return;
        setError(e instanceof Error ? e.message : String(e));
      } finally {
        if (!signal?.aborted) setLoading(false);
      }
    },
    [range, items, requestKey],
  );

  // Loads as soon as the wallet, range or filters change; debounced so
  // typing in the search box doesn't fire a request per key.
  useEffect(() => {
    if (items.length === 0 || loadedFor === requestKey) return;
    const controller = new AbortController();
    const timer = setTimeout(() => load(controller.signal), 400);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [items.length, loadedFor, requestKey, load]);

  const shownTiers = (["liquid", "thin", "few"] as const).filter((t) =>
    tiers.has(t),
  );
  const basisLabel = basis === "floorUsd" ? "floor" : "median";

  const valueAxis = {
    beginAtZero: true,
    grace: "10%",
    grid: { color: GRID },
    border: { display: false },
    ticks: {
      color: TEXT_SECONDARY,
      callback: (v: string | number) => usd(Number(v)),
    },
  } as const;
  const dateAxis = {
    grid: { display: false },
    border: { color: GRID },
    ticks: { color: TEXT_SECONDARY, maxTicksLimit: 8, maxRotation: 0 },
  } as const;

  const options: ChartOptions<"line"> = {
    maintainAspectRatio: false,
    animation: { duration: 200 },
    interaction: { mode: "index", intersect: false },
    plugins: {
      legend: {
        position: "top",
        align: "start",
        labels: {
          color: TEXT_PRIMARY,
          usePointStyle: true,
          pointStyle: "rectRounded",
          boxWidth: 10,
          boxHeight: 10,
        },
      },
      tooltip: {
        ...tooltipStyle,
        itemSort: (a, b) => a.datasetIndex - b.datasetIndex,
        callbacks: {
          label: (ctx) => ` ${ctx.dataset.label}: ${usd(ctx.parsed.y ?? 0)}`,
          footer: (tooltipItems) => {
            const i = tooltipItems[0]?.dataIndex;
            if (i === undefined || !data) return "";
            const lines = [];
            if (mode === "tiers") {
              const total = tooltipItems.reduce(
                (sum, it) => sum + (it.parsed.y ?? 0),
                0,
              );
              lines.push(`Total: ${usd(total)}`);
            }
            lines.push(
              `${data.coverage[i]} of ${data.requested} collections priced`,
              `${data.listings[i].toLocaleString()} listings`,
            );
            return lines.join("\n");
          },
        },
      },
    },
    scales: {
      x: dateAxis,
      y: { ...valueAxis, stacked: mode === "tiers" },
    },
  };

  const lineStyle = (color: string) => ({
    borderColor: color,
    backgroundColor: color,
    borderWidth: 2,
    tension: 0,
    pointRadius: 0,
    pointHoverRadius: 5,
    pointHoverBorderColor: SURFACE,
    pointHoverBorderWidth: 2,
    pointHoverBackgroundColor: color,
  });

  const datasets = !data
    ? []
    : mode === "lines"
      ? [
          {
            label: `Wallet value (${basisLabel})`,
            data: data.series.liquid[basis].map(
              (v, i) =>
                v + data.series.thin[basis][i] + data.series.few[basis][i],
            ),
            ...lineStyle(SERIES.liquid),
          },
          {
            label: `Like-for-like (${data.basket.size} collections priced since day 1)`,
            data: data.basket[basis],
            ...lineStyle(SERIES.thin),
          },
        ]
      : // Stacked: the first layer fills to the axis, each next one to the
        // layer under it, so no two fills overlap.
        shownTiers.map((tier, i) => ({
          label: TIER_LABEL[tier],
          data: data.series[tier][basis],
          ...lineStyle(SERIES[tier]),
          backgroundColor: `${SERIES[tier]}59`,
          fill: i === 0 ? "origin" : "-1",
        }));

  const listingOptions: ChartOptions<"bar"> = {
    maintainAspectRatio: false,
    animation: { duration: 200 },
    plugins: {
      legend: { display: false },
      tooltip: {
        ...tooltipStyle,
        callbacks: {
          label: (ctx) => ` ${(ctx.parsed.y ?? 0).toLocaleString()} listings`,
        },
      },
    },
    scales: {
      x: { ...dateAxis, ticks: { ...dateAxis.ticks, display: false } },
      y: {
        beginAtZero: true,
        grid: { color: GRID },
        border: { display: false },
        ticks: { color: TEXT_SECONDARY, maxTicksLimit: 3 },
      },
    },
  };

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-3 text-sm">
        <Segmented
          value={range}
          onChange={setRange}
          options={[
            ["7d", "7d"],
            ["30d", "30d"],
            ["90d", "90d"],
            ["all", "All"],
          ]}
        />
        <Segmented
          value={mode}
          onChange={setMode}
          options={[
            ["lines", "Total"],
            ["tiers", "By tier"],
          ]}
        />
        <Segmented
          value={basis}
          onChange={setBasis}
          options={[
            ["floorUsd", "Floor"],
            ["medianUsd", "Median"],
          ]}
        />
        {mode === "tiers" && (
          <div className="flex items-center gap-2">
            {(["liquid", "thin", "few"] as const).map((tier) => (
              <label key={tier} className="flex items-center gap-1">
                <input
                  type="checkbox"
                  checked={tiers.has(tier)}
                  onChange={() =>
                    setTiers((prev) => {
                      const next = new Set(prev);
                      if (next.has(tier)) next.delete(tier);
                      else next.add(tier);
                      return next;
                    })
                  }
                />
                {TIER_LABEL[tier]}
              </label>
            ))}
          </div>
        )}
        {error && !loading && (
          <Button size="sm" onClick={() => load()}>
            Retry
          </Button>
        )}
        {loading && (
          <span className="text-xs text-muted-foreground">
            Loading {items.length} collections…
          </span>
        )}
      </div>

      {error && <p className="text-xs text-destructive">{error}</p>}
      {(capped || full) && priced.length > AUTO_LOAD_LIMIT && (
        <p className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
          {capped
            ? `Showing the top ${items.length} of ${priced.length} priced collections by value (${Math.round(valueShare * 100)}% of today's value).`
            : `Showing all ${priced.length} priced collections.`}
          <Button
            size="sm"
            variant="outline"
            disabled={loading}
            onClick={() => setFull(!full)}
          >
            {capped
              ? `Load all ${priced.length} (one request each)`
              : `Top ${AUTO_LOAD_LIMIT} only`}
          </Button>
        </p>
      )}

      {!data ? (
        <Empty>
          {items.length === 0
            ? "No priced collections with the current filters."
            : error
              ? "Couldn't load price history."
              : "Loading price history…"}
        </Empty>
      ) : data.dates.length === 0 ? (
        <Empty>objekt.top has no history for these collections yet.</Empty>
      ) : (
        <>
          <div className="h-80">
            <Line options={options} data={{ labels: data.dates, datasets }} />
          </div>
          <div>
            <p className="mb-1 text-xs text-muted-foreground">
              Listings across your collections (supply on the market)
            </p>
            <div className="h-24">
              <Bar
                options={listingOptions}
                data={{
                  labels: data.dates,
                  datasets: [
                    {
                      data: data.listings,
                      backgroundColor: NEUTRAL,
                      borderRadius: 2,
                      borderSkipped: "start",
                      categoryPercentage: 0.9,
                      barPercentage: 0.9,
                    },
                  ],
                }}
              />
            </div>
          </div>
          <p className="text-xs text-muted-foreground">
            Daily snapshots of asking prices from objekt.top (tracking began{" "}
            {data.dates[0]}). Today&apos;s copies are used for every day; a day
            with no listing carries the last price forward. &quot;Wallet
            value&quot; also rises when more of your collections get listed;
            like-for-like only follows the {data.basket.size} collections priced
            from the first day.
          </p>
          {data.failed > 0 && (
            <p className="text-xs text-destructive">
              {data.failed} collection histories failed to load and are left
              out.
            </p>
          )}
        </>
      )}
    </div>
  );
}

const tooltipStyle = {
  backgroundColor: "rgba(25,25,25,0.95)",
  borderColor: "rgba(255,255,255,0.15)",
  borderWidth: 1,
  titleColor: TEXT_PRIMARY,
  bodyColor: TEXT_PRIMARY,
  footerColor: TEXT_SECONDARY,
  footerFont: { weight: "normal" as const },
  padding: 10,
  boxPadding: 4,
  usePointStyle: true,
};

function Empty({ children }: { children: React.ReactNode }) {
  return (
    <p className="flex h-40 items-center justify-center text-center text-xs text-muted-foreground">
      {children}
    </p>
  );
}

function Segmented<T extends string>({
  value,
  onChange,
  options,
}: {
  value: T;
  onChange: (value: T) => void;
  options: [T, string][];
}) {
  return (
    <div className="inline-flex rounded-md border p-0.5">
      {options.map(([key, label]) => (
        <button
          key={key}
          type="button"
          onClick={() => onChange(key)}
          className={`rounded px-2.5 py-1 text-xs ${
            value === key
              ? "bg-foreground text-background"
              : "text-muted-foreground hover:text-foreground"
          }`}
        >
          {label}
        </button>
      ))}
    </div>
  );
}

function Select<T extends string>({
  label,
  value,
  onChange,
  options,
}: {
  label: string;
  value: T;
  onChange: (value: T) => void;
  options: [T, string][];
}) {
  return (
    <label className="flex items-center gap-1 text-xs">
      <span className="text-muted-foreground">{label}</span>
      <select
        value={value}
        onChange={(e) => onChange(e.target.value as T)}
        className="rounded-md border bg-background px-2 py-1"
      >
        {options.map(([key, text]) => (
          <option key={key} value={key}>
            {text}
          </option>
        ))}
      </select>
    </label>
  );
}
