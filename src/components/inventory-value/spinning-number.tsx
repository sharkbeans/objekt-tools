"use client";

import { useEffect, useRef } from "react";
import { cn } from "@/lib/utils";

/**
 * A number whose digits roll like drums to each new value (adapted from
 * transitions.dev's "Spinning counter"). Takes an already formatted string,
 * so "$1,234" or "42%" keep their symbols; only 0-9 roll. On mount it rolls
 * up from zeros. Honors prefers-reduced-motion.
 */

const STYLES = `
:root {
  --reel-step-dur: 130ms;
  --reel-stagger: 90ms;
  --reel-ease: cubic-bezier(0.35, -0.02, 0.43, 1);
  --reel-cell: 1.2em;
  --reel-side-scale: 0.7;
  --reel-side-offset: 0.52em;
  --reel-side-blur: max(0.067em, 0.171em - 2.1px);
  --reel-side-opacity: 0.17;
  --reel-center-scale: 0.9;
  --reel-center-blur: 0.042em;
  --reel-antic-dur: 100ms;
  --reel-antic-scale: 0.94;
  --reel-antic-lift: 0.125em;
  --reel-land-dur: 740ms;
  --reel-land-peak: 1.03;
}
.t-reel {
  display: inline-flex;
  align-items: center;
  height: var(--reel-cell);
  font-variant-numeric: tabular-nums;
}
.t-reel-col {
  position: relative;
  display: inline-block;
  height: var(--reel-cell);
  line-height: var(--reel-cell);
}
.t-reel-sizer { visibility: hidden; }
.t-reel-digit {
  position: absolute;
  inset: 0;
  display: flex;
  align-items: center;
  justify-content: center;
  will-change: transform, filter, opacity;
}
.t-reel-sep {
  display: inline-block;
  height: var(--reel-cell);
  line-height: var(--reel-cell);
}
@media (prefers-reduced-motion: reduce) {
  .t-reel-digit { filter: none !important; }
}
`;

function injectStyles() {
  if (typeof document === "undefined") return;
  if (document.getElementById("t-reel-styles")) return;
  const el = document.createElement("style");
  el.id = "t-reel-styles";
  el.textContent = STYLES;
  document.head.appendChild(el);
}

const STEP = (50 * Math.PI) / 180; // drum angle between two digits
const ENTER_MS = 120; // rest to rolling
const FADE_END = 1.8; // steps from the middle where a digit is gone
const LAND_AT = 0.6; // steps from the middle where the target starts landing
const ARRIVE_AT = 0.29; // share of the spring where it reaches the middle
const CLEAR_MS = 200; // blur + neighbours clearing at the start of the spring

type Tokens = {
  stepDur: number;
  stagger: number;
  ease: (x: number) => number;
  offset: number;
  sideScale: number;
  sideBlur: number;
  sideOpacity: number;
  centerScale: number;
  centerBlur: number;
  anticDur: number;
  anticScale: number;
  anticLift: number;
  landDur: number;
  landPeak: number;
};

type Look = { angle: number; scale: number; back: number };

type Column = {
  cells: HTMLSpanElement[];
  digit: number;
  from: number;
  done: boolean;
  landAt?: number;
  landFrom?: Look;
};

type Land = { scale: number; lift: number; opacity: number; arrive: number };

function token(name: string, fallback: number) {
  const v = Number.parseFloat(
    getComputedStyle(document.documentElement).getPropertyValue(name),
  );
  return Number.isNaN(v) ? fallback : v;
}

// Lengths are in em, so measure them in px on the element itself.
function length(el: HTMLElement, name: string, fallbackEm: number) {
  const probe = document.createElement("span");
  probe.style.cssText = `position:absolute;visibility:hidden;width:var(${name})`;
  el.appendChild(probe);
  const px = probe.getBoundingClientRect().width;
  probe.remove();
  return (
    px || fallbackEm * (Number.parseFloat(getComputedStyle(el).fontSize) || 24)
  );
}

function bezier([x1, y1, x2, y2]: number[]) {
  const at = (a: number, b: number, t: number) =>
    3 * a * t * (1 - t) * (1 - t) + 3 * b * t * t * (1 - t) + t * t * t;
  return (x: number) => {
    if (x <= 0) return 0;
    if (x >= 1) return 1;
    let lo = 0;
    let hi = 1;
    let t = x;
    for (let i = 0; i < 20; i++) {
      if (at(x1, x2, t) < x) lo = t;
      else hi = t;
      t = (lo + hi) / 2;
    }
    return at(y1, y2, t);
  };
}

function readTokens(el: HTMLElement): Tokens {
  const css = getComputedStyle(document.documentElement);
  const m = css
    .getPropertyValue("--reel-ease")
    .match(/cubic-bezier\(([^)]+)\)/);
  return {
    stepDur: token("--reel-step-dur", 130),
    stagger: token("--reel-stagger", 90),
    ease: bezier(
      m ? m[1].split(",").map(Number.parseFloat) : [0.35, -0.02, 0.43, 1],
    ),
    offset: length(el, "--reel-side-offset", 0.52),
    sideScale: token("--reel-side-scale", 0.7),
    sideBlur: length(el, "--reel-side-blur", 0.083),
    sideOpacity: token("--reel-side-opacity", 0.17),
    centerScale: token("--reel-center-scale", 0.9),
    centerBlur: length(el, "--reel-center-blur", 0.042),
    anticDur: token("--reel-antic-dur", 100),
    anticScale: token("--reel-antic-scale", 0.94),
    anticLift: length(el, "--reel-antic-lift", 0.125),
    landDur: token("--reel-land-dur", 740),
    landPeak: token("--reel-land-peak", 1.03),
  };
}

function smooth(x: number) {
  const c = Math.max(0, Math.min(1, x));
  return c * c * (3 - 2 * c);
}

// Damped wave: starts at 1, crosses 0, swings negative (the bounce), ends at 0.
function wave(s: number) {
  return s >= 1 ? 0 : Math.exp(-3 * s) * Math.cos(3 * Math.PI * s) * (1 - s);
}
const WAVE_TROUGH = (() => {
  let low = 0;
  for (let i = 1; i < 400; i++) low = Math.min(low, wave(i / 400));
  return -low;
})();

function buildColumns(el: HTMLElement, str: string): Column[] {
  el.replaceChildren();
  const cols: Column[] = [];
  for (const ch of str) {
    if (ch < "0" || ch > "9") {
      const sep = document.createElement("span");
      sep.className = "t-reel-sep";
      sep.textContent = ch;
      el.appendChild(sep);
      continue;
    }
    const col = document.createElement("span");
    col.className = "t-reel-col";
    const sizer = document.createElement("span");
    sizer.className = "t-reel-sizer";
    sizer.textContent = "0";
    col.appendChild(sizer);
    const cells: HTMLSpanElement[] = [];
    for (let d = 0; d < 10; d++) {
      const cell = document.createElement("span");
      cell.className = "t-reel-digit";
      cell.textContent = String(d);
      col.appendChild(cell);
      cells.push(cell);
    }
    el.appendChild(col);
    cols.push({ cells, digit: +ch, from: +ch, done: false });
  }
  return cols;
}

function rest(col: Column, digit: number) {
  col.cells.forEach((cell, d) => {
    cell.style.transform = "none";
    cell.style.filter = "none";
    cell.style.zIndex = "";
    cell.style.opacity = d === digit ? "1" : "0";
  });
}

function look(dist: number, middle: number, o: Tokens): Look {
  const angle = Math.min(dist * STEP, Math.PI / 2);
  // 1 in the middle, 0 at one step away, below 0 further back.
  const face = (Math.cos(angle) - Math.cos(STEP)) / (1 - Math.cos(STEP));
  return {
    angle,
    scale: o.sideScale + (middle - o.sideScale) * face,
    back:
      dist <= 1
        ? 1 + (o.sideOpacity - 1) * dist
        : o.sideOpacity * (1 - (dist - 1) / (FADE_END - 1)),
  };
}

function place(
  col: Column,
  pos: number,
  spread: number,
  middle: number,
  o: Tokens,
  land: Land | null,
) {
  const radius = o.offset / Math.sin(STEP);
  col.cells.forEach((cell, d) => {
    let p = (((d - pos) % 10) + 10) % 10;
    if (p > 5) p -= 10;
    const dist = Math.abs(p);
    if (dist >= FADE_END) {
      cell.style.opacity = "0";
      return;
    }
    const l = look(dist, middle, o);
    // Upcoming digits sit above the middle, so the drum turns downward.
    let y = (p < 0 ? 1 : -1) * radius * Math.sin(l.angle);
    const blur =
      (o.centerBlur + (o.sideBlur - o.centerBlur) * Math.min(dist, 1)) * spread;
    const away = Math.max(0, Math.min(1, (dist - 0.3) / 0.5));
    let opacity = l.back * (1 - (1 - spread) * away);
    let scale = l.scale;
    let z = 100 - Math.round(dist * 10);
    if (land && d === col.digit) {
      y = y * land.arrive + land.lift;
      scale = land.scale;
      opacity = land.opacity;
      z = 200;
    }
    cell.style.transform = `translateY(${y.toFixed(2)}px) scale(${scale.toFixed(4)})`;
    cell.style.filter = blur > 0.01 ? `blur(${blur.toFixed(2)}px)` : "none";
    cell.style.opacity = opacity.toFixed(3);
    cell.style.zIndex = String(z);
  });
}

const digitsOf = (s: string) => s.replace(/[^0-9]/g, "");

/** Rolls `el` from the digits of `from` to `to`. Returns a cancel function. */
function roll(el: HTMLElement, from: string, to: string, onDone: () => void) {
  const cols = buildColumns(el, to);
  if (matchMedia("(prefers-reduced-motion: reduce)").matches) {
    for (const c of cols) rest(c, c.digit);
    onDone();
    return () => {};
  }
  const o = readTokens(el);
  // Each column starts on its digit of the old value, aligned from the right.
  const fromDigits = digitsOf(from)
    .padStart(cols.length, "0")
    .slice(-cols.length);
  cols.forEach((c, i) => {
    c.from = +fromDigits[i];
    rest(c, c.from);
    if (c.from === c.digit) c.done = true;
  });
  const t0 = performance.now();
  let raf = 0;
  const tick = () => {
    const t = performance.now() - t0;
    let running = false;
    cols.forEach((c, i) => {
      if (c.done) return;
      const local = t - i * o.stagger;
      if (local <= 0) {
        running = true;
        return;
      }
      const total = (c.digit - c.from + 10) % 10;
      // Time per number is fixed, so a longer roll takes longer.
      const pos = c.from + total * o.ease(local / (total * o.stepDur));
      const enter = Math.min(1, local / ENTER_MS);
      if (c.landAt === undefined && c.from + total - pos < LAND_AT)
        c.landAt = t;
      const since = c.landAt === undefined ? -1 : t - c.landAt;
      if (since >= o.anticDur + o.landDur) {
        rest(c, c.digit);
        c.done = true;
        return;
      }
      running = true;
      const middle = 1 + (o.centerScale - 1) * enter;
      let spread = enter;
      let land: Land | null = null;
      if (since >= 0) {
        // Start from how the target looks right now, so nothing jumps.
        if (!c.landFrom) c.landFrom = look(c.from + total - pos, middle, o);
        const arrive = 1 - smooth(since / (o.anticDur + o.landDur * ARRIVE_AT));
        if (since < o.anticDur) {
          // Anticipation: pulls back against the roll.
          const a = smooth(since / o.anticDur);
          land = {
            scale: c.landFrom.scale + (o.anticScale - c.landFrom.scale) * a,
            lift: -o.anticLift * a,
            opacity: c.landFrom.back + (1 - c.landFrom.back) * a,
            arrive,
          };
        } else {
          // Spring: snaps into the middle, past 100%, then settles.
          const sp = since - o.anticDur;
          const sn = sp / o.landDur;
          const w = wave(sn);
          land = {
            scale:
              sn < 1 / 6
                ? 1 + (o.anticScale - 1) * w
                : 1 - ((o.landPeak - 1) * w) / WAVE_TROUGH,
            lift: -o.anticLift * w,
            opacity: 1,
            arrive,
          };
          spread = 1 - Math.min(1, sp / CLEAR_MS);
        }
      }
      place(c, pos, spread, middle, o, land);
    });
    if (running) raf = requestAnimationFrame(tick);
    else onDone();
  };
  tick();
  return () => cancelAnimationFrame(raf);
}

export function SpinningNumber({
  value,
  className,
}: {
  /** The formatted value, e.g. "$1,234". Only its digits roll. */
  value: string;
  className?: string;
}) {
  const ref = useRef<HTMLSpanElement>(null);
  const shown = useRef<string | null>(null);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    injectStyles();
    // First time: roll up from zeros. After that: from the last value.
    const from = shown.current ?? digitsOf(value).replace(/./g, "0");
    if (from === value) {
      for (const c of buildColumns(el, value)) rest(c, c.digit);
      return;
    }
    let done = false;
    const cancel = roll(el, from, value, () => {
      done = true;
    });
    shown.current = value;
    return () => {
      cancel();
      // Cut off before landing (e.g. Strict Mode's re-run): roll again from
      // the same start rather than skipping the animation.
      if (!done) shown.current = from;
    };
  }, [value]);

  return (
    <span className={cn("inline-flex", className)}>
      <span className="sr-only">{value}</span>
      <span ref={ref} aria-hidden className="t-reel" />
    </span>
  );
}
