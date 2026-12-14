"use client";

import type { AnimationSequence } from "motion/react";
import { useAnimate } from "motion/react";
import type { CSSProperties, ReactNode } from "react";
import { useEffect, useRef, useState } from "react";
import { cn } from "@/lib/utils";
import styles from "./spin.module.css";
import fx from "./spin-stages.module.css";

/*
 * Motion-driven spin sequence. Each stage runs one timeline on mount and
 * calls onComplete when it ends; the parent only switches stages.
 */

// Deterministic PRNG so the scatter/shatter layout is stable per mount.
function mulberry32(seed: number) {
  let a = seed;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function randomSeed() {
  return Math.floor(Math.random() * 2 ** 31);
}

function useSequence(build: () => AnimationSequence, onComplete: () => void) {
  const [scope, animate] = useAnimate<HTMLDivElement>();
  const buildRef = useRef(build);
  const doneRef = useRef(onComplete);
  buildRef.current = build;
  doneRef.current = onComplete;

  useEffect(() => {
    let cancelled = false;
    const timeline = animate(buildRef.current());
    timeline.finished.then(() => {
      if (!cancelled) doneRef.current();
    });
    return () => {
      cancelled = true;
      timeline.stop();
    };
  }, [animate]);

  return scope;
}

function CardFace({
  className,
  style,
  ...rest
}: {
  className?: string;
  style?: CSSProperties;
  [data: `data-${string}`]: string | number | undefined;
}) {
  return (
    <div className={cn(styles.cardBack, className)} style={style} {...rest}>
      <span className={styles.cardLogo} />
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Loading: the chosen objekt dims while cards sweep past, then fades.  */
/* ------------------------------------------------------------------ */

const sweepCards = Array.from({ length: 10 }, (_, i) => `sweep-${i}`);

export function LoadingStage({
  card,
  onComplete,
}: {
  card: ReactNode;
  onComplete: () => void;
}) {
  const scope = useSequence(
    () => [
      [
        "[data-loader-card]",
        { scale: [1, 1.03, 1, 1.03, 1] },
        { duration: 1.3, ease: "easeInOut", at: 0 },
      ],
      [
        "[data-loader]",
        { opacity: [1, 0], scale: [1, 0.96] },
        { duration: 0.3, ease: "easeIn", at: 1.3 },
      ],
    ],
    onComplete,
  );

  return (
    <div ref={scope} className={fx.fill}>
      <div data-loader className={fx.loader}>
        <div className={fx.loaderSweep} aria-hidden="true">
          {sweepCards.map((key) => (
            <CardFace key={key} className={fx.loaderSweepCard} />
          ))}
        </div>
        <div data-loader-card className={fx.loaderCard}>
          {card}
        </div>
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Carousel: 3D ring spins in, collapses to one card, bursts to a pile. */
/* ------------------------------------------------------------------ */

const RING_COUNT = 12;
const BURST_COUNT = 16;
const ringCards = Array.from({ length: RING_COUNT }, (_, i) => `ring-${i}`);
// The ring stops at 120deg, which leaves card 8 (8 * 30deg) facing front.
// It turns with rising angles, so the front cards travel to the right.
const RING_START = -300;
const RING_END = 120;
const FRONT_CARD = 8;
// Must match .ringStage/.ring: perspective, radius and tilt.
const PERSPECTIVE = 680;
const RING_R = 225;
const RING_TILT = -7;
// Where the front card lands on screen at ring scale 1.
const FRONT_DEPTH = RING_R * Math.cos((RING_TILT * Math.PI) / 180);
const FRONT_SCALE = PERSPECTIVE / (PERSPECTIVE - FRONT_DEPTH);
const FRONT_Y = -RING_R * Math.sin((RING_TILT * Math.PI) / 180) * FRONT_SCALE;

export function CarouselStage({ onComplete }: { onComplete: () => void }) {
  const [burst] = useState(() => {
    const rand = mulberry32(randomSeed());
    return Array.from({ length: BURST_COUNT }, (_, i) => ({
      key: `burst-${i}`,
      x0: (rand() - 0.5) * 12,
      y0: (rand() - 0.5) * 12,
      r0: (rand() - 0.5) * 6,
      x: (rand() - 0.5) * 300,
      y: (rand() - 0.5) * 360,
      rotate: (rand() - 0.5) * 14,
      scale: 0.95 + rand() * 0.15,
    }));
  });

  const scope = useSequence(() => {
    // Timings follow a screen recording of the real spin.
    const SPIN = 2.25; // ring spin, ends with the front card facing us
    const HERO = SPIN; // front card swaps for a flat copy
    const RING_SCALE_END = 0.68; // ring has pulled back by then
    const BURST = HERO + 0.85; // single card becomes a pile and bursts
    const seq: AnimationSequence = [
      // Ring rushes in from the distance, blurred and spinning fast.
      [
        "[data-ring-stage]",
        { opacity: [0, 1] },
        { duration: 0.35, ease: "easeOut", at: 0 },
      ],
      [
        "[data-ring-stage]",
        { filter: ["blur(10px)", "blur(0px)"] },
        { duration: 0.7, ease: [0.16, 1, 0.3, 1], at: 0 },
      ],
      [
        "[data-ring-stage]",
        { scale: [0.35, 0.94, 1.02, RING_SCALE_END, RING_SCALE_END] },
        {
          duration: SPIN,
          times: [0, 0.8 / SPIN, 1.35 / SPIN, 1.8 / SPIN, 1],
          ease: [[0.16, 1, 0.3, 1], "easeInOut", "easeInOut", "linear"],
          at: 0,
        },
      ],
      // Tilted while it hovers, level again before the cards drop out.
      [
        "[data-ring-stage]",
        { rotate: [-10, -8, 0] },
        { duration: 1.8, times: [0, 0.6, 1], ease: "easeInOut", at: 0 },
      ],
      // Fast, then almost still so the cards can be seen, then a last
      // sweep that brings the front card round.
      [
        "[data-ring]",
        {
          rotateX: [RING_TILT, RING_TILT],
          rotateY: [RING_START, -110, -85, RING_END],
        },
        {
          duration: SPIN,
          times: [0, 0.9 / SPIN, 1.75 / SPIN, 1],
          ease: [[0.2, 0.7, 0.4, 1], "linear", [0.5, 0, 0.6, 1]],
          at: 0,
        },
      ],
      // Cards blur out of the ring during the last sweep. Animate the faces,
      // not the card: a filter or opacity on the card would flatten it and
      // its back face would never show.
      [
        "[data-ring-card]:not([data-front]) [data-face='front']",
        { opacity: [1, 0], filter: ["blur(0px)", "blur(6px)"] },
        {
          duration: 0.22,
          at: 1.8,
          delay: (i: number) => ((i * 7) % RING_COUNT) * 0.035,
        },
      ],
      [
        "[data-ring-card]:not([data-front]) [data-face='back']",
        { opacity: [0.3, 0] },
        {
          duration: 0.22,
          at: 1.8,
          delay: (i: number) => ((i * 7) % RING_COUNT) * 0.035,
        },
      ],
      // Swap the front ring card for a flat copy in the same spot.
      [
        "[data-hero]",
        {
          opacity: [0, 1],
          scale: RING_SCALE_END * FRONT_SCALE,
          y: RING_SCALE_END * FRONT_Y,
          rotate: 0,
        },
        { duration: 0.01, at: HERO },
      ],
      [
        "[data-front] [data-face]",
        { opacity: [null, 0] },
        { duration: 0.01, at: HERO + 0.01 },
      ],
      // It pops towards us, shrinks away, then eases back a little.
      [
        "[data-hero]",
        { scale: 1.45, y: 12, rotate: -3 },
        { duration: 0.1, ease: "easeOut", at: HERO + 0.02 },
      ],
      [
        "[data-hero]",
        { scale: 0.69, y: 0, rotate: 0 },
        { duration: 0.3, ease: [0.65, 0, 0.35, 1], at: HERO + 0.12 },
      ],
      [
        "[data-hero]",
        { scale: 0.8 },
        { duration: 0.3, ease: [0.33, 1, 0.68, 1], at: HERO + 0.42 },
      ],
      // Becomes a pile of 16, which bursts and fades.
      ["[data-hero]", { opacity: 0 }, { duration: 0.01, at: BURST + 0.02 }],
    ];
    burst.forEach((b, i) => {
      seq.push([
        `[data-burst="${i}"]`,
        {
          // Starts at 0: in a timeline the first keyframe holds until the
          // segment begins, so a leading 1 would show the card all along.
          opacity: [0, 1, 1, 0],
          x: [b.x0, b.x],
          y: [b.y0, b.y],
          rotate: [b.r0, b.rotate],
          scale: [0.8, b.scale],
        },
        {
          duration: 0.34,
          ease: [0.16, 1, 0.3, 1],
          opacity: { duration: 0.34, times: [0, 0.01, 0.5, 1] },
          at: BURST + i * 0.006,
        },
      ]);
    });
    return seq;
  }, onComplete);

  return (
    <div ref={scope} className={fx.fill}>
      <div data-ring-stage className={fx.ringStage}>
        <div data-ring className={fx.ring}>
          {ringCards.map((key, i) => (
            <div
              key={key}
              data-ring-card
              data-front={i === FRONT_CARD ? "" : undefined}
              className={fx.ringCard}
              style={{
                transform: `rotateY(${(360 / RING_COUNT) * i}deg) translateZ(var(--ring-r))`,
              }}
            >
              <CardFace data-face="front" className={fx.ringFace} />
              {/* Seen from behind, across the ring: dim and out of focus. */}
              <CardFace
                data-face="back"
                className={cn(fx.ringFace, fx.ringFaceBack)}
              />
            </div>
          ))}
        </div>
      </div>
      <CardFace data-hero className={fx.heroCard} />
      {burst.map((b, i) => (
        <CardFace key={b.key} data-burst={i} className={fx.burstCard} />
      ))}
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Reveal: float, fly-flip, shine, flare, glass shatter, objekt rises.  */
/* ------------------------------------------------------------------ */

interface Shard {
  points: string;
  origin: string;
  x: number;
  y: number;
  rotate: number;
  rotateX: number;
  rotateY: number;
  brightness: number;
  delay: number;
}

// Radial glass break around an impact point: tiny pieces in the middle,
// bigger ones towards the edges. Works in card units (100 x 150).
function buildShards(seed: number): Shard[] {
  const rand = mulberry32(seed);
  const W = 100;
  const H = 150;
  const ix = 50;
  const iy = 70;
  const rays = 10;
  const radii = [7, 18, 34, 58, 130];
  const step = (Math.PI * 2) / rays;
  const turn = rand() * step;
  // vertex[k][j]: ring k (0 is the impact point), ray j.
  const vertex: Array<Array<[number, number]>> = [
    Array.from({ length: rays }, () => [ix, iy] as [number, number]),
  ];
  for (const r of radii) {
    vertex.push(
      Array.from({ length: rays }, (_, j) => {
        const a = turn + j * step + (rand() - 0.5) * step * 0.5;
        const rr = r * (1 + (rand() - 0.5) * 0.35);
        return [ix + Math.cos(a) * rr, iy + Math.sin(a) * rr];
      }),
    );
  }

  const shards: Shard[] = [];
  const add = (poly: Array<[number, number]>) => {
    const clamp = (v: number, max: number) => Math.max(0, Math.min(max, v));
    const cx = poly.reduce((t, p) => t + clamp(p[0], W), 0) / poly.length;
    const cy = poly.reduce((t, p) => t + clamp(p[1], H), 0) / poly.length;
    const dx = cx - ix;
    const dy = cy - iy;
    const len = Math.hypot(dx, dy) || 1;
    // Card units to px at the card's settled size (~180px wide).
    const push = len * 1.8 * (0.5 + rand() * 0.6);
    shards.push({
      points: poly
        .map(([x, y]) => `${(x / W) * 100}% ${(y / H) * 100}%`)
        .join(", "),
      origin: `${(cx / W) * 100}% ${(cy / H) * 100}%`,
      x: (dx / len) * push,
      y: (dy / len) * push + 10 + rand() * 25,
      rotate: (rand() - 0.5) * 160,
      rotateX: (rand() - 0.5) * 300,
      rotateY: (rand() - 0.5) * 300,
      brightness: 0.8 + rand() * 0.7,
      delay: (len / 90) * 0.04,
    });
  };
  for (let k = 0; k < radii.length; k++) {
    for (let j = 0; j < rays; j++) {
      const n = (j + 1) % rays;
      const a = vertex[k][j];
      const b = vertex[k][n];
      const c = vertex[k + 1][n];
      const d = vertex[k + 1][j];
      if (k === 0) add([a, c, d]);
      else if (k >= 3 && rand() > 0.5) {
        add([a, b, c]);
        add([a, c, d]);
      } else add([a, b, c, d]);
    }
  }
  return shards;
}

export function RevealStage({
  front,
  back,
  broken,
  onComplete,
}: {
  front: ReactNode;
  back: ReactNode;
  broken: boolean;
  onComplete: () => void;
}) {
  const [shards] = useState(() => buildShards(randomSeed()));

  const scope = useSequence(() => {
    // Timings follow a screen recording of the real spin.
    const T = {
      flip: 0.87,
      settle: 1.55,
      shine: 1.6,
      charge: 2.05,
      flare: 2.12,
      shatter: 2.4,
      appear: 2.75,
      grow: 3.85,
      spin: 5.15,
      glow: 6.35,
      end: 6.9,
    };
    const seq: AnimationSequence = [
      // Small, tilted, bobbing card.
      [
        "[data-card]",
        { opacity: [0, 1] },
        { duration: 0.1, ease: "easeOut", at: 0 },
      ],
      [
        "[data-card]",
        {
          scale: [0.45, 0.47],
          rotateZ: [14, 10, 13],
          rotateY: [-22, -14, -20],
          x: [-20, -12, -14],
          y: [-8, -14, -10],
        },
        { duration: T.flip, ease: "easeInOut", at: 0 },
      ],
      // One full turn while flying at the camera; it comes out leaning the
      // other way.
      [
        "[data-card]",
        {
          scale: [0.47, 1.2],
          rotateZ: [13, -12],
          rotateY: [-20, 360],
          rotateX: [0, -10, 0],
          x: [-14, 0],
          y: [-10, 0],
        },
        { duration: 0.68, ease: [0.3, 0.15, 0.35, 1], at: T.flip },
      ],
      // Straightens up, then drifts back a touch.
      [
        "[data-card]",
        { scale: 1.02, rotateZ: 0 },
        { duration: 0.5, ease: [0.33, 1, 0.68, 1], at: T.settle },
      ],
      [
        "[data-card]",
        { scale: 0.96 },
        { duration: T.shatter - T.charge, ease: "linear", at: T.charge },
      ],
      // Shine sweep across the face.
      [
        "[data-shine]",
        { x: ["-130%", "130%"] },
        { duration: 0.45, ease: "easeInOut", at: T.shine },
      ],
      // Charge up, then the diagonal flare.
      [
        "[data-card-front]",
        {
          filter: [
            "brightness(1) saturate(1)",
            "brightness(1.55) saturate(1.6)",
          ],
        },
        { duration: T.shatter - T.charge, ease: "easeIn", at: T.charge },
      ],
      [
        "[data-flare]",
        { opacity: [0, 1, 0.85], scaleX: [0.1, 1.5] },
        { duration: 0.25, ease: "easeOut", at: T.flare },
      ],
      // Shatter.
      ["[data-card]", { opacity: 0 }, { duration: 0.01, at: T.shatter }],
      ["[data-shatter]", { opacity: 1 }, { duration: 0.01, at: T.shatter }],
      [
        "[data-shatter]",
        { filter: ["brightness(1.7)", "brightness(0.75)"] },
        { duration: 0.45, ease: "easeOut", at: T.shatter },
      ],
      [
        "[data-flare]",
        { opacity: [0.85, 0], scaleX: [1.5, 2] },
        { duration: 0.2, ease: "easeOut", at: T.shatter },
      ],
      [
        "[data-flash]",
        { opacity: [0, 0.8, 0], scale: [0.4, 1] },
        { duration: 0.25, ease: "easeOut", at: T.shatter - 0.03 },
      ],
      // Objekt fades in small, blurred and glowing, ...
      [
        "[data-result]",
        {
          opacity: [0, 1],
          scale: [0.57, 0.59],
          filter: ["blur(16px) brightness(1.8)", "blur(0px) brightness(1)"],
        },
        { duration: 0.75, ease: "easeOut", at: T.appear },
      ],
      [
        "[data-result-glow]",
        { opacity: [1, 1] },
        { duration: 0.01, at: T.appear },
      ],
      // ... grows past its size and settles, losing the glow, ...
      [
        "[data-result]",
        { scale: [0.59, 1.18, 1.12] },
        {
          duration: 0.9,
          times: [0, 0.67, 1],
          ease: [[0.33, 1, 0.68, 1], "easeInOut"],
          at: T.grow,
        },
      ],
      [
        "[data-result-glow]",
        { opacity: 0 },
        { duration: 0.35, ease: "easeOut", at: T.grow },
      ],
      // ... then glows again before the result screen.
      [
        "[data-result-glow]",
        { opacity: [0, 1] },
        { duration: 0.3, ease: "easeOut", at: T.glow },
      ],
      ["[data-result]", { opacity: 1 }, { duration: 0.01, at: T.end }],
    ];

    shards.forEach((s, i) => {
      seq.push([
        `[data-shard="${i}"]`,
        {
          x: [0, s.x],
          y: [0, s.y],
          rotate: [0, s.rotate],
          rotateX: [0, s.rotateX],
          rotateY: [0, s.rotateY],
          opacity: [1, 1, 0],
        },
        {
          duration: 0.6,
          ease: [0.2, 0.7, 0.4, 1],
          opacity: { duration: 0.6, times: [0, 0.35, 1] },
          at: T.shatter + s.delay,
        },
      ]);
    });

    if (!broken) {
      seq.push([
        "[data-result-card]",
        { rotateY: [0, 360] },
        { duration: 0.85, ease: [0.65, 0, 0.35, 1], at: T.spin },
      ]);
    } else {
      seq.push([
        "[data-result]",
        { x: [0, -8, 7, -5, 3, 0] },
        { duration: 0.45, ease: "easeOut", at: T.grow + 0.9 },
      ]);
    }
    return seq;
  }, onComplete);

  return (
    <div ref={scope} className={fx.revealStage}>
      <div className={fx.revealCardStage}>
        <div data-card className={fx.revealCard}>
          <div data-card-front className={fx.revealFace}>
            <CardFace className={fx.revealFaceInner} />
            <div className={fx.shineClip}>
              <div data-shine className={fx.shine} />
            </div>
          </div>
          <div className={cn(fx.revealFace, fx.revealFaceBack)}>
            <CardFace className={fx.revealFaceInner} />
          </div>
        </div>
      </div>

      <div data-flare className={fx.flare} aria-hidden="true" />
      <div data-flash className={fx.flash} aria-hidden="true" />

      <div data-shatter className={fx.shatter} aria-hidden="true">
        {shards.map((s, i) => (
          <CardFace
            key={s.points}
            data-shard={i}
            className={fx.shard}
            style={{
              clipPath: `polygon(${s.points})`,
              transformOrigin: s.origin,
              filter: `brightness(${s.brightness})`,
            }}
          />
        ))}
      </div>

      <div data-result className={fx.result}>
        <div
          data-result-glow
          className={cn(fx.resultGlow, broken && fx.resultGlowBroken)}
        />
        <div data-result-card className={fx.resultCard}>
          <div className={fx.resultFace}>{front}</div>
          {!broken && (
            <div className={cn(fx.resultFace, fx.resultFaceBack)}>{back}</div>
          )}
        </div>
      </div>
    </div>
  );
}
