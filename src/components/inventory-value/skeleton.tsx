"use client";

import { useEffect, useState } from "react";
import { cn } from "@/lib/utils";
import {
  ChangeRowGhost,
  ChartGhost,
  Ghost,
  HighlightGhost,
  LegendGhost,
  MoverRowGhost,
  ThumbGhost,
} from "./placeholders";
/** The layouts a skeleton can stand in for. */
export type ConceptId = "portfolio" | "binder" | "share";

/**
 * Loading states, adapted from transitions.dev: P14 (skeleton pulses, then
 * cross-fades into the content with a matching cross-blur) and P15 (a
 * shimmer band sweeping through text).
 *
 * P14 stacks both layers absolutely in a fixed-height box; a page is
 * taller than its skeleton, so here they share one grid cell instead, and
 * keyframes (not transitions) run the reveal so it plays on mount.
 */

const STYLES = `
:root {
  --skel-pulse-dur: 1000ms;
  --skel-pulse-min: 0.5;
  --skel-reveal-dur: 400ms;
  --skel-reveal-blur: 2px;
  --skel-reveal-ease: ease-in-out;
  --shimmer-dur: 2000ms;
  --shimmer-band: 400%;
}
.t-skel { display: grid; }
.t-skel > * { grid-area: 1 / 1; min-width: 0; }
.t-skel-skeleton.is-pulsing > * {
  animation: t-skel-pulse var(--skel-pulse-dur) ease-in-out infinite;
}
.t-skel-skeleton.is-leaving {
  pointer-events: none;
  animation: t-skel-out var(--skel-reveal-dur) var(--skel-reveal-ease) forwards;
}
.t-skel-content {
  animation: t-skel-in var(--skel-reveal-dur) var(--skel-reveal-ease) both;
}
@keyframes t-skel-pulse {
  0%, 100% { opacity: 1; }
  50% { opacity: var(--skel-pulse-min); }
}
@keyframes t-skel-out {
  from { opacity: 1; filter: blur(0); }
  to { opacity: 0; filter: blur(var(--skel-reveal-blur)); }
}
@keyframes t-skel-in {
  from { opacity: 0; filter: blur(var(--skel-reveal-blur)); }
  to { opacity: 1; filter: blur(0); }
}
.t-shimmer { position: relative; display: inline-block; }
.t-shimmer::before {
  content: attr(data-text);
  position: absolute;
  inset: 0;
  pointer-events: none;
  background-image: linear-gradient(90deg, transparent 0%, transparent 40%,
    var(--foreground) 50%, transparent 60%, transparent 100%);
  background-size: var(--shimmer-band) 100%;
  background-position: 100% 0;
  background-repeat: no-repeat;
  -webkit-background-clip: text;
  background-clip: text;
  color: transparent;
  -webkit-text-fill-color: transparent;
  animation: t-shimmer var(--shimmer-dur) linear infinite;
}
@keyframes t-shimmer {
  0% { background-position: 100% 0; }
  100% { background-position: 0% 0; }
}
@media (prefers-reduced-motion: reduce) {
  .t-skel-skeleton.is-pulsing > *,
  .t-shimmer::before { animation: none; }
  .t-skel-skeleton.is-leaving { animation-duration: 1ms; }
  .t-skel-content { animation: none; }
}
`;

function injectStyles() {
  if (typeof document === "undefined") return;
  if (document.getElementById("t-skel-styles")) return;
  const el = document.createElement("style");
  el.id = "t-skel-styles";
  el.textContent = STYLES;
  document.head.appendChild(el);
}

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
  const [leaving, setLeaving] = useState(false);
  const [gone, setGone] = useState(ready);

  useEffect(injectStyles, []);
  useEffect(() => {
    if (!ready) {
      setLeaving(false);
      setGone(false);
      return;
    }
    setLeaving(true);
    const timer = setTimeout(() => setGone(true), REVEAL_MS + 50);
    return () => clearTimeout(timer);
  }, [ready]);

  return (
    <div className="t-skel">
      {!gone && (
        <div
          aria-hidden={ready}
          className={cn(
            "t-skel-skeleton",
            leaving ? "is-leaving" : "is-pulsing",
          )}
        >
          {skeleton}
        </div>
      )}
      {ready && <div className="t-skel-content">{children}</div>}
    </div>
  );
}

/** Text with a highlight band sweeping through it (P15). */
export function Shimmer({
  text,
  className,
}: {
  text: string;
  className?: string;
}) {
  useEffect(injectStyles, []);
  return (
    <span
      data-text={text}
      role="status"
      className={cn("t-shimmer text-muted-foreground", className)}
    >
      {text}
    </span>
  );
}

function Bone({ className }: { className?: string }) {
  return <div className={cn("rounded-md bg-muted", className)} />;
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
    <Shimmer
      text={
        nickname ? `Valuing ${nickname}'s inventory…` : "Valuing inventory…"
      }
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
            <p className="text-5xl font-extrabold tracking-[-0.04em] tabular-nums">
              {/* SpinningNumber's cells are 1.2em tall: match them. */}
              <Ghost
                text="MYR 000"
                className="inline-block h-[1.2em] rounded-md leading-[1.2em]"
              />
            </p>
          </div>
          <div className="min-h-[5rem] space-y-2">
            <p className="flex items-center gap-1.5 text-sm text-muted-foreground">
              Change in 30d
            </p>
            <ChangeRowGhost label="Your wallet" />
            <ChangeRowGhost label="Current collection" />
          </div>
          <ul className="space-y-3">
            <HighlightGhost label="Biggest price drop" />
            <HighlightGhost label="Biggest price rise" />
            <HighlightGhost label="Priciest objekt" />
          </ul>
          <div className="space-y-3">
            <div className="space-y-1.5">
              <Bone className="h-2 rounded-full" />
              <p className="text-xs">
                <Ghost text="MYR 000 solid · MYR 00 thin" />
              </p>
            </div>
          </div>
        </div>
        <div className="min-w-0 space-y-3">
          <div className="flex items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-sm">
              <LegendGhost />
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
        </div>
      </section>
      <section className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {[
          "Objekts counted",
          "Duplicates worth",
          "Top 10 objekts",
          "Not counted",
        ].map((label) => (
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
        ))}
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
