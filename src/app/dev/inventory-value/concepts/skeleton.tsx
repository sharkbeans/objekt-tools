"use client";

import { useEffect, useState } from "react";
import { cn } from "@/lib/utils";
import type { ConceptId } from "./concepts";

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
  return <PortfolioSkeleton status={status} />;
}

function PortfolioSkeleton({ status }: { status: React.ReactNode }) {
  return (
    <div className="space-y-6">
      <section className="grid gap-6 rounded-lg border border-border bg-card p-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.6fr)]">
        <div className="flex flex-col justify-between gap-6">
          <div className="space-y-3">
            <p className="text-sm">{status}</p>
            <Bone className="h-12 w-56" />
          </div>
          <div className="space-y-3">
            <Bone className="h-2 w-full rounded-full" />
            <Bone className="h-3 w-40" />
            <div className="grid grid-cols-2 gap-6">
              <Bone className="h-11" />
              <Bone className="h-11" />
            </div>
          </div>
        </div>
        <div className="space-y-3">
          <div className="flex justify-between">
            <Bone className="h-4 w-48" />
            <Bone className="h-7 w-40" />
          </div>
          <Bone className="h-[260px]" />
        </div>
      </section>
      <section className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {[0, 1, 2, 3].map((i) => (
          <div
            key={i}
            className="space-y-2 rounded-lg border border-border bg-card p-4"
          >
            <Bone className="h-3 w-24" />
            <Bone className="h-7 w-20" />
            <Bone className="h-3 w-32" />
          </div>
        ))}
      </section>
      <section className="grid gap-6 lg:grid-cols-2">
        {[0, 1].map((p) => (
          <div
            key={p}
            className="space-y-4 rounded-lg border border-border bg-card p-5"
          >
            <Bone className="h-5 w-32" />
            {[0, 1, 2, 3, 4].map((i) => (
              <div key={i} className="flex items-center gap-3">
                <Bone className="aspect-[5.5/8.5] w-9 rounded-[3px]" />
                <div className="flex-1 space-y-1.5">
                  <Bone className="h-3.5 w-36" />
                  <Bone className="h-3 w-20" />
                </div>
                <Bone className="h-4 w-14" />
              </div>
            ))}
          </div>
        ))}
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
