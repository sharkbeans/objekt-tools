"use client";

import { useState } from "react";
import { useMoney } from "@/components/inventory-value/currency";
import type { Derived } from "@/components/inventory-value/derive";
import { totalFontSize } from "@/components/inventory-value/money";
import {
  ConfidenceBars,
  Delta,
  OTHER,
  RangeTabs,
  SLOT,
  shortName,
  Thumb,
  useWalletHistory,
  ValueLine,
} from "@/components/inventory-value/shared";
import { SpinningNumber } from "@/components/inventory-value/spinning-number";
import type {
  HistoryRange,
  InventoryValueResponse,
} from "@/lib/inventory-value";

/**
 * Concept C, "Share card": one 1200×630 image people post, the way Steam
 * inventory sites get passed around. Would become an OG image route.
 */
export function ShareCard({
  data,
  d,
}: {
  data: InventoryValueResponse;
  d: Derived;
}) {
  const { format, short: usd, code } = useMoney();
  const total = format(d.totalUsd);
  const [range, setRange] = useState<HistoryRange>("30d");
  const history = useWalletHistory(data.collections, range);
  const h = history.data;
  const prices = h?.priceFloorUsd ?? [];
  const priceChange =
    prices.length > 1 && prices[0] > 0
      ? prices[prices.length - 1] / prices[0] - 1
      : null;

  const members = d.members.filter((g) => g.valueUsd > 0);
  const split = [
    ...members.slice(0, 5).map((g, i) => ({ ...g, color: SLOT[i] })),
    ...(members.length > 5
      ? [
          {
            key: "Other",
            valueUsd: members.slice(5).reduce((s, g) => s + g.valueUsd, 0),
            color: OTHER,
          },
        ]
      : []),
  ];

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <p className="text-sm text-muted-foreground">
          1200 × 630, the size link previews use. Range sets the price line.
        </p>
        <RangeTabs value={range} onChange={setRange} />
      </div>

      <div className="overflow-x-auto">
        <div className="grid h-[630px] w-[1200px] grid-cols-[minmax(0,1fr)_auto] gap-12 overflow-hidden rounded-xl border border-border bg-[#050505] p-12">
          <div className="flex min-w-0 flex-col">
            <div className="flex items-center gap-2 text-lg font-semibold text-white/60">
              <span className="font-extrabold text-white">objekt.my</span>
              <span>·</span>
              <span>inventory value</span>
            </div>

            <p className="mt-10 text-2xl font-semibold text-white">
              {data.nickname}
            </p>
            <p
              className="leading-none font-extrabold tracking-[-0.05em] text-white tabular-nums"
              style={{ fontSize: totalFontSize(total) }}
            >
              <SpinningNumber value={total} />
            </p>
            <p className="mt-3 text-lg text-white/60">
              {data.totals.objekts.toLocaleString()} objekts ·{" "}
              {d.valuedObjekts.toLocaleString()} counted
            </p>

            <div className="mt-8 flex items-center gap-5">
              <div className="w-[220px]">
                {h ? (
                  <ValueLine
                    dates={h.dates}
                    lines={[{ label: "Value", data: prices, color: "#efefef" }]}
                    height={48}
                    axes={false}
                  />
                ) : (
                  <div className="h-[48px]" />
                )}
              </div>
              <p className="text-lg text-white/60">
                Last {range} <Delta value={priceChange} className="font-bold" />
              </p>
            </div>

            <div className="mt-auto space-y-2.5">
              <div className="flex h-3 gap-[2px] overflow-hidden rounded-full">
                {split.map((s) => (
                  <div
                    key={s.key}
                    style={{
                      width: `${(s.valueUsd / d.totalUsd) * 100}%`,
                      backgroundColor: s.color,
                    }}
                  />
                ))}
              </div>
              <div className="flex flex-wrap gap-x-5 gap-y-1 text-base text-white/80">
                {split.map((s) => (
                  <span
                    key={s.key}
                    className="inline-flex items-center gap-1.5"
                  >
                    <span
                      className="size-2.5 rounded-sm"
                      style={{ backgroundColor: s.color }}
                    />
                    {s.key}
                    <span className="text-white/50 tabular-nums">
                      {Math.round((s.valueUsd / d.totalUsd) * 100)}%
                    </span>
                  </span>
                ))}
              </div>
            </div>
          </div>

          <div className="flex w-[480px] flex-col">
            <p className="text-sm font-semibold tracking-wide text-white/50 uppercase">
              Priciest
            </p>
            <div className="mt-4 grid grid-cols-3 gap-4">
              {d.priciest.slice(0, 3).map((c) => (
                <div key={c.collectionId} className="space-y-2">
                  <Thumb c={c} className="w-full rounded-[6px]" />
                  <p className="truncate text-sm text-white/70">
                    {shortName(c)}
                  </p>
                  <p className="flex items-center justify-between text-xl font-bold text-white tabular-nums">
                    {usd(c.priceUsd)}
                    <ConfidenceBars tier={c.tier} />
                  </p>
                </div>
              ))}
            </div>
            <ol className="mt-4 space-y-1.5 text-base">
              {d.priciest.slice(3, 5).map((c, i) => (
                <li
                  key={c.collectionId}
                  className="flex items-center justify-between border-t border-white/10 pt-1.5 text-white/80"
                >
                  <span>
                    <span className="mr-2 text-white/40">{i + 4}</span>
                    {shortName(c)}
                  </span>
                  <span className="font-bold text-white tabular-nums">
                    {usd(c.priceUsd)}
                  </span>
                </li>
              ))}
            </ol>
            <p className="mt-auto text-xs text-white/40">
              Lowest asking prices on objekt.top,{" "}
              {new Date(data.marketFetchedAt).toLocaleDateString("en-US", {
                month: "short",
                day: "numeric",
                year: "numeric",
              })}
              . Asking prices, not sales. Non-transferable objekts not counted.
              {code !== "USD" && ` Converted to ${code} at today's rate.`}
            </p>
          </div>
        </div>
      </div>
    </div>
  );
}
