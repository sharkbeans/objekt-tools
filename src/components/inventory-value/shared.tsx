"use client";

import {
  CategoryScale,
  Chart as ChartJS,
  type ChartOptions,
  Filler,
  LinearScale,
  LineElement,
  PointElement,
  Tooltip,
} from "chart.js";
import { InfoIcon } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { Line } from "react-chartjs-2";
import {
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
  Tooltip as UiTooltip,
} from "@/components/ui/tooltip";
import type {
  HistoryRange,
  ValuedCollection,
  ValueTier,
  WalletHistoryResponse,
} from "@/lib/inventory-value";
import { cn } from "@/lib/utils";
import { useMoney } from "./currency";
import { CONFIDENCE, DOWN, hasAsk, OTHER, SLOT, UP } from "./derive";

ChartJS.register(
  CategoryScale,
  Filler,
  LinearScale,
  LineElement,
  PointElement,
  Tooltip,
);

export { DOWN, OTHER, SLOT, UP };

/** An (i) that keeps explanations off the page: hover, focus or tap to read. */
export function InfoTip({
  label,
  children,
  className,
  wide,
}: {
  /** What the tip is about, for screen readers. */
  label: string;
  children: React.ReactNode;
  className?: string;
  /** Room for a diagram. */
  wide?: boolean;
}) {
  const [open, setOpen] = useState(false);
  return (
    <TooltipProvider>
      <UiTooltip open={open} onOpenChange={setOpen}>
        <TooltipTrigger
          type="button"
          aria-label={label}
          // Tooltips don't open on tap; toggle so phones can read them too.
          onClick={(e) => {
            e.preventDefault();
            e.stopPropagation();
            setOpen((v) => !v);
          }}
          className={cn(
            "inline-flex shrink-0 rounded-full align-middle text-muted-foreground outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring",
            className,
          )}
        >
          <InfoIcon className="size-3.5" />
        </TooltipTrigger>
        <TooltipContent
          className={cn(
            "space-y-2.5 py-2.5 text-xs",
            wide ? "w-72 max-w-72" : "w-60",
          )}
        >
          {children}
        </TooltipContent>
      </UiTooltip>
    </TooltipProvider>
  );
}

/**
 * A tooltip's points, one per row, each led by a small visual (a line
 * swatch, confidence bars, an icon) so the tip reads at a glance.
 */
export function TipRows({ children }: { children: React.ReactNode }) {
  return <ul className="space-y-1.5">{children}</ul>;
}

export function TipRow({
  mark,
  children,
}: {
  /** The visual on the left, centred on the first line of text. */
  mark: React.ReactNode;
  children: React.ReactNode;
}) {
  return (
    <li className="flex items-start gap-2">
      <span
        aria-hidden
        className="flex h-4 w-5 shrink-0 items-center justify-center text-muted-foreground"
      >
        {mark}
      </span>
      <span className="min-w-0 leading-4">{children}</span>
    </li>
  );
}

/**
 * The chart's two lines. The wallet line is solid; the collection line is
 * dashed whenever the wallet line is drawn beside it.
 */
export const LINE_KEYS = {
  wallet: { label: "Your wallet", color: SLOT[0] },
  today: { label: "Current collection", color: SLOT[1] },
} as const;

/** A line's swatch and name, as the legend and change rows show it. */
export function LegendKey({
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
      <LineSwatch color={color} dashed={dashed} />
      {label}
    </span>
  );
}

/** A chart line's key, for a TipRow mark or a legend. */
export function LineSwatch({
  color,
  dashed,
}: {
  color: string;
  dashed?: boolean;
}) {
  return (
    <span
      className="w-5 shrink-0 border-t-2"
      style={{ borderColor: color, borderStyle: dashed ? "dashed" : "solid" }}
    />
  );
}

const TEXT_SECONDARY = "#9c9c9c";
const GRID = "rgba(255,255,255,0.06)";

/**
 * Signal-strength bars: how many people are selling, so how sure the price
 * is. Nothing when that wasn't checked.
 */
export function ConfidenceBars({
  tier,
  className,
  withLabel,
}: {
  tier: ValueTier;
  className?: string;
  withLabel?: boolean;
}) {
  if (tier === "unchecked") return null;
  const { bars, label, hint, color } = CONFIDENCE[tier];
  return (
    <span
      className={cn("inline-flex items-center gap-1.5", className)}
      title={`${label}: ${hint}`}
    >
      <span aria-hidden className="inline-flex h-2.5 items-end gap-[2px]">
        {[1, 2, 3].map((n) => (
          <span
            key={n}
            className={cn(
              "w-[3px] rounded-[1px]",
              n > bars && "bg-current opacity-20",
            )}
            style={{
              height: `${n * 33}%`,
              backgroundColor: n <= bars ? color : undefined,
            }}
          />
        ))}
      </span>
      {withLabel ? (
        <span className="text-xs font-medium" style={{ color }}>
          {label}
        </span>
      ) : (
        <span className="sr-only">{label}</span>
      )}
    </span>
  );
}

export function Thumb({
  c,
  className,
}: {
  c: ValuedCollection;
  className?: string;
}) {
  return (
    // biome-ignore lint/performance/noImgElement: dev-only, remote Cosmo images
    <img
      src={c.thumbnailImage}
      alt={`${c.member} ${c.season} ${c.collectionNo}`}
      loading="lazy"
      className={cn("aspect-[5.5/8.5] rounded-[3px] object-cover", className)}
    />
  );
}

export const shortName = (c: ValuedCollection) =>
  `${c.member} ${c.season.replace(/^([A-Za-z]+)0?(\d+)$/, (_, s, n) => `${s[0]}${n}`)} ${c.collectionNo}`;

export function RangeTabs({
  value,
  onChange,
}: {
  value: HistoryRange;
  onChange: (r: HistoryRange) => void;
}) {
  const ranges: [HistoryRange, string][] = [
    ["7d", "7D"],
    ["30d", "30D"],
    ["90d", "90D"],
    ["all", "All"],
  ];
  return (
    <div className="inline-flex rounded-md border border-border p-0.5">
      {ranges.map(([r, label]) => (
        <button
          key={r}
          type="button"
          onClick={() => onChange(r)}
          className={cn(
            "rounded-[3px] px-2.5 py-1 text-xs font-medium transition-colors",
            r === value
              ? "bg-foreground text-background"
              : "text-muted-foreground hover:text-foreground",
          )}
        >
          {label}
        </button>
      ))}
    </div>
  );
}

/** Collections a price history covers: each is a request to objekt.top. */
const HISTORY_LIMIT = 300;

/** The ones it covers: the most valuable, as `collections` come sorted. */
const historyCollections = (collections: ValuedCollection[]) =>
  collections.filter(hasAsk).slice(0, HISTORY_LIMIT);

/** What the value chart covers, when that isn't everything. */
export function historyNote(
  collections: ValuedCollection[],
  totalUsd: number,
): string {
  const priced = collections.filter(hasAsk).length;
  const covered = historyCollections(collections).reduce(
    (sum, c) => sum + (c.valueUsd ?? 0),
    0,
  );
  const share = totalUsd > 0 ? Math.round((covered / totalUsd) * 100) : 0;
  if (share >= 100) return "";
  return priced > HISTORY_LIMIT
    ? `Top ${HISTORY_LIMIT} collections only, ${share}% of the total`
    : `Objekts with WTS listings only, ${share}% of the total`;
}

/** The wallet's price history for its 300 most valuable priced collections. */
export function useWalletHistory(
  collections: ValuedCollection[],
  range: HistoryRange,
  /** The wallet, so the history follows its transfers. */
  address?: string,
) {
  const items = useMemo(
    () =>
      historyCollections(collections).map((c) => ({
        slug: c.slug,
        owned: c.owned,
        tier: c.tier,
      })),
    [collections],
  );
  const key = `${range}|${address ?? ""}|${items.map((i) => `${i.slug}:${i.owned}`).join(",")}`;
  const [state, setState] = useState<{
    key: string;
    data: WalletHistoryResponse | null;
    error: string | null;
  }>({ key: "", data: null, error: null });

  useEffect(() => {
    if (items.length === 0) return;
    const controller = new AbortController();
    const timer = setTimeout(async () => {
      try {
        const response = await fetch("/api/inventory-value/history", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ range, items, address }),
          signal: controller.signal,
        });
        const body = await response.json();
        if (!response.ok) throw new Error(body.error ?? response.statusText);
        setState({ key, data: body as WalletHistoryResponse, error: null });
      } catch (error) {
        if (controller.signal.aborted) return;
        setState({ key, data: null, error: String(error) });
      }
    }, 250);
    return () => {
      controller.abort();
      clearTimeout(timer);
    };
  }, [key, items, range, address]);

  return {
    data: state.key === key ? state.data : null,
    error: state.key === key ? state.error : null,
    loading: state.key !== key && items.length > 0,
  };
}

const formatDay = (date: string) =>
  new Date(`${date}T00:00:00Z`).toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
    timeZone: "UTC",
  });

const pageFont = () =>
  typeof document === "undefined"
    ? undefined
    : getComputedStyle(document.body).fontFamily;

/**
 * A plain line chart in the app's ink: one or two series, straight
 * segments, crosshair tooltip. Optional second line is dashed.
 */
export function ValueLine({
  dates,
  lines,
  height = 260,
  axes = true,
  detail,
}: {
  dates: string[];
  lines: {
    label: string;
    data: number[];
    color: string;
    dashed?: boolean;
    /** The tooltip's line for this series on day i, given its value. */
    sentence?: (value: string, i: number) => string;
  }[];
  height?: number;
  axes?: boolean;
  /** An extra tooltip line for day i. */
  detail?: (i: number) => string;
}) {
  const { format: usd, short } = useMoney();
  const data = {
    labels: dates.map(formatDay),
    datasets: lines.map((l) => ({
      label: l.label,
      data: l.data,
      borderColor: l.color,
      backgroundColor: l.color,
      borderWidth: 2,
      borderDash: l.dashed ? [5, 4] : undefined,
      tension: 0,
      pointRadius: 0,
      pointHoverRadius: axes ? 4 : 0,
      pointHoverBorderColor: "#0a0a0a",
      pointHoverBorderWidth: 2,
    })),
  };
  const options: ChartOptions<"line"> = {
    responsive: true,
    maintainAspectRatio: false,
    animation: false,
    interaction: { mode: "index", intersect: false },
    plugins: {
      legend: { display: false },
      tooltip: {
        enabled: axes,
        backgroundColor: "#191919",
        borderColor: "rgba(255,255,255,0.12)",
        borderWidth: 1,
        titleColor: "#efefef",
        bodyColor: "#efefef",
        padding: 12,
        boxPadding: 6,
        // The page's own font, not Chart.js's Helvetica.
        titleFont: { family: pageFont(), size: 14, weight: "bold" },
        bodyFont: { family: pageFont(), size: 14 },
        bodySpacing: 6,
        callbacks: {
          label: (ctx) => {
            const value = usd(ctx.parsed.y ?? 0);
            const sentence = lines[ctx.datasetIndex]?.sentence;
            return sentence
              ? ` ${sentence(value, ctx.dataIndex)}`
              : ` ${ctx.dataset.label}: ${value}`;
          },
          afterBody: (items) =>
            detail && items[0] ? ` ${detail(items[0].dataIndex)}` : "",
        },
      },
    },
    scales: {
      x: {
        display: axes,
        grid: { display: false },
        border: { display: false },
        ticks: { color: TEXT_SECONDARY, maxTicksLimit: 6, maxRotation: 0 },
      },
      y: {
        display: axes,
        position: "right",
        grid: { color: GRID },
        border: { display: false },
        ticks: {
          color: TEXT_SECONDARY,
          maxTicksLimit: 5,
          callback: (v) => short(Number(v)),
        },
      },
    },
  };
  return (
    <div style={{ height }}>
      <Line data={data} options={options} />
    </div>
  );
}

export function Delta({
  value,
  className,
}: {
  value: number | null;
  className?: string;
}) {
  if (value === null || !Number.isFinite(value)) {
    return <span className={className}>—</span>;
  }
  const up = value > 0;
  const flat = value === 0;
  return (
    <span
      className={cn("tabular-nums", className)}
      style={{ color: flat ? undefined : up ? UP : DOWN }}
    >
      {flat ? "" : up ? "▲ " : "▼ "}
      {Math.abs(value * 100).toFixed(Math.abs(value) < 0.1 ? 1 : 0)}%
    </span>
  );
}
