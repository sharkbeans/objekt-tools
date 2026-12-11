"use client";

import { useEffect, useState } from "react";
import { LoadingStatus } from "@/components/loading-status";
import { cn } from "@/lib/utils";
import { CurrencyMenu } from "./currency";
import {
  ChangeRowGhost,
  ChartGhost,
  Ghost,
  HighlightGhost,
  LegendKeys,
  MoverRowGhost,
  ThumbGhost,
} from "./placeholders";
/** The layouts a skeleton can stand in for. */
export type ConceptId = "portfolio" | "binder" | "share";

/**
 * Loading states, from transitions.dev: the skeleton's placeholder fills
 * pulse (never the labels and borders around them), then cross-fade into
 * the page with a matching cross-blur; a matrix dot loader and a thinking
 * line say what's happening meanwhile. Styles: .t-skel-stack, .t-bone and
 * .t-think in globals.css.
 */

// Keep in step with --reveal-dur in globals.css.
const REVEAL_MS = 400;

/**
 * Shows `skeleton` until `ready`, then cross-fades to `children`. The
 * skeleton stays mounted for the length of the fade, then goes.
 */
export function Reveal({
  ready,
  skeleton,
  children,
}: {
  ready: boolean;
  skeleton: React.ReactNode;
  children: React.ReactNode;
}) {
  const [gone, setGone] = useState(ready);

  useEffect(() => {
    if (!ready) {
      setGone(false);
      return;
    }
    const timer = setTimeout(() => setGone(true), REVEAL_MS + 50);
    return () => clearTimeout(timer);
  }, [ready]);

  return (
    <div className="t-skel-stack">
      {!gone && (
        <div
          aria-hidden={ready}
          className={ready ? "t-skel-stack-out" : "t-bones-pulse"}
        >
          {skeleton}
        </div>
      )}
      {ready && <div className="t-reveal-in">{children}</div>}
    </div>
  );
}

/** What valuing a wallet does, in order: the API's steps. */
function valuingStates(nickname: string) {
  return [
    `Finding ${nickname}'s wallet…`,
    `Reading ${nickname}'s objekts…`,
    "Checking today's market prices…",
    "Adding up the value…",
  ];
}

function Bone({ className }: { className?: string }) {
  return <div className={cn("t-bone rounded-md bg-muted", className)} />;
}

/** The shape of the concept that's loading, so nothing jumps on arrival. */
export function ConceptSkeleton({
  concept,
  nickname,
}: {
  concept: ConceptId;
  nickname: string;
}) {
  const status = (
    <LoadingStatus
      states={valuingStates(nickname || "this collector")}
      className="text-sm"
    />
  );
  if (concept === "binder") return <BinderSkeleton status={status} />;
  if (concept === "share") {
    return (
      <div className="space-y-4">
        <p className="text-sm">{status}</p>
        <Bone className="aspect-[1200/630] w-full max-w-[1200px] rounded-xl" />
      </div>
    );
  }
  return <PortfolioSkeleton status={status} nickname={nickname} />;
}

/**
 * Concept A while the wallet is valued: the same boxes, rows and line
 * heights as Portfolio, text placeholders included, so the real page lands
 * on it without anything moving.
 */
function PortfolioSkeleton({
  status,
  nickname,
}: {
  status: React.ReactNode;
  nickname: string;
}) {
  return (
    <div className="space-y-6">
      <section className="grid gap-6 rounded-lg border border-border bg-card p-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.6fr)]">
        <div className="flex flex-col justify-between gap-6">
          <div className="space-y-1">
            <p className="flex items-center gap-1.5 text-sm text-muted-foreground">
              {nickname ? status : <Ghost text="sharkbeans's inventory" />}
            </p>
            <div className="flex items-baseline gap-2">
              <p className="text-5xl font-extrabold tracking-[-0.04em] tabular-nums">
                {/* SpinningNumber's cells are 1.2em tall: match them. */}
                <Ghost
                  text="$000,000"
                  className="inline-block h-[1.2em] rounded-md leading-[1.2em]"
                />
              </p>
              <CurrencyMenu className="text-xl font-semibold" />
            </div>
          </div>
          <div className="min-h-[5rem] space-y-2">
            <p className="flex items-center gap-1.5 text-sm text-muted-foreground">
              Change in 30d
            </p>
            <ChangeRowGhost line="wallet" />
            <ChangeRowGhost line="today" />
          </div>
          <ul className="space-y-3">
            <HighlightGhost label="Biggest price drop" />
            <HighlightGhost label="Biggest price rise" />
            <HighlightGhost label="Most expensive" />
          </ul>
          <div className="space-y-3">
            <div className="space-y-1.5">
              <div className="flex h-3.5 items-center">
                <Bone className="h-2 w-full rounded-full" />
              </div>
              <p className="text-xs">
                <Ghost text="MYR 000 solid · MYR 00 thin · MYR 00 unsure" />
              </p>
            </div>
          </div>
        </div>
        <div className="min-w-0 space-y-3">
          <div className="flex items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-sm">
              <LegendKeys />
            </div>
            <div className="inline-flex rounded-md border border-border p-0.5">
              {["7D", "30D", "90D", "All"].map((label) => (
                <span
                  key={label}
                  className="rounded-[3px] px-2.5 py-1 text-xs font-medium text-muted-foreground"
                >
                  {label}
                </span>
              ))}
            </div>
          </div>
          <ChartGhost />
          {/* Where the chart's note goes, if it has one. */}
          <div className="min-h-4" />
        </div>
      </section>
      <section className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {["Objekts counted", "Duplicates", "Top 10 objekts", "Not counted"].map(
          (label) => (
            <div
              key={label}
              className="rounded-lg border border-border bg-card p-4"
            >
              <p className="flex items-center gap-1.5 text-xs text-muted-foreground">
                {label}
              </p>
              <p className="mt-1 text-2xl font-bold tracking-[-0.03em] tabular-nums">
                <Ghost
                  text="000"
                  className="inline-block h-[1.2em] leading-[1.2em]"
                />
              </p>
              <p className="mt-1 text-xs">
                <Ghost text="of 000 transferable" />
              </p>
            </div>
          ),
        )}
      </section>
      <section className="grid gap-6 lg:grid-cols-2">
        <div className="rounded-lg border border-border bg-card p-5">
          <h2 className="mb-3 font-bold tracking-[-0.02em]">Most valuable</h2>
          <ul className="divide-y divide-border">
            {Array.from({ length: 8 }, (_, i) => (
              // biome-ignore lint/suspicious/noArrayIndexKey: fixed placeholder rows
              <li key={i} className="py-1">
                <div className="-mx-2 flex w-[calc(100%+1rem)] items-center gap-3 px-2 py-1">
                  <span className="w-4 text-right text-xs text-muted-foreground tabular-nums">
                    {i + 1}
                  </span>
                  <ThumbGhost className="w-9" />
                  <div className="min-w-0 flex-1">
                    <p className="text-sm font-medium">
                      <Ghost text="SeoYeon D2 000Z" />
                    </p>
                    <p className="text-xs">
                      <Ghost text="Special ▮▮▮ solid" />
                    </p>
                  </div>
                  <p className="text-sm font-semibold tabular-nums">
                    <Ghost text="MYR 00.00" />
                  </p>
                </div>
              </li>
            ))}
          </ul>
          <div className="mt-2 w-full rounded-md border border-border py-2 text-center text-sm text-muted-foreground">
            See prices for all collections
          </div>
        </div>
        <div className="rounded-lg border border-border bg-card p-5">
          <h2 className="mb-3 font-bold tracking-[-0.02em]">
            Biggest moves, 30d
          </h2>
          <div className="grid gap-4 sm:grid-cols-2">
            {["Up", "Down"].map((title) => (
              <div key={title}>
                <p className="mb-1 text-xs font-medium text-muted-foreground">
                  {title}
                </p>
                <ul className="space-y-2">
                  {[0, 1, 2].map((i) => (
                    <MoverRowGhost key={i} />
                  ))}
                </ul>
              </div>
            ))}
          </div>
        </div>
      </section>
    </div>
  );
}

function BinderSkeleton({ status }: { status: React.ReactNode }) {
  return (
    <div className="space-y-6">
      <section className="flex flex-wrap items-end justify-between gap-4 border-b border-border pb-5">
        <div className="space-y-2">
          <p className="text-sm">{status}</p>
          <Bone className="h-10 w-48" />
        </div>
        <div className="flex gap-2">
          <Bone className="h-9 w-32" />
          <Bone className="h-9 w-32" />
        </div>
      </section>
      <Bone className="h-6 w-40" />
      <div className="grid grid-cols-3 gap-3 sm:grid-cols-5 lg:grid-cols-7">
        {Array.from({ length: 14 }, (_, i) => (
          // biome-ignore lint/suspicious/noArrayIndexKey: fixed placeholder cards
          <div key={i} className="space-y-1.5">
            <Bone className="aspect-[5.5/8.5] w-full rounded-[6px]" />
            <Bone className="mx-auto h-3 w-3/4" />
          </div>
        ))}
      </div>
    </div>
  );
}
