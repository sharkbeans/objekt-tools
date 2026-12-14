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
/* Loading: the S mark traces itself, fills, then the stage fades out. */
/* ------------------------------------------------------------------ */

const sweepCards = Array.from({ length: 10 }, (_, i) => `sweep-${i}`);

const markPaths = [
  "M22 33 L50 15 L50 35 L22 53 Z",
  "M10 49 L38 31 L38 51 L10 69 Z",
];

export function LoadingStage({
  card,
  onComplete,
}: {
  card: ReactNode;
  onComplete: () => void;
}) {
  const scope = useSequence(
    () => [
      ["[data-mark]", { opacity: [0, 1] }, { duration: 0.2, at: 0 }],
      [
        "[data-mark-path]",
        { pathLength: [0, 1] },
        { duration: 0.65, ease: [0.65, 0, 0.35, 1], at: 0.05 },
      ],
      [
        "[data-mark-path]",
        { fillOpacity: [0, 1] },
        { duration: 0.25, ease: "easeOut", at: 0.65 },
      ],
      [
        "[data-mark]",
        { scale: [1, 1.08, 1] },
        { duration: 0.35, ease: "easeOut", at: 0.7 },
      ],
      [
        "[data-mark-path]",
        { fillOpacity: [1, 0], pathLength: [1, 0] },
        { duration: 0.35, ease: "easeIn", at: 1.15 },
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
        <div className={fx.loaderCard}>{card}</div>
        <svg
          data-mark
          className={fx.mark}
          viewBox="0 0 60 84"
          aria-hidden="true"
        >
          {markPaths.map((d) => (
            <path
              key={d}
              data-mark-path
              d={d}
              fill="white"
              fillOpacity={0}
              stroke="white"
              strokeWidth={2}
              strokeLinejoin="round"
            />
          ))}
        </svg>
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

export function CarouselStage({ onComplete }: { onComplete: () => void }) {
  const [burst] = useState(() => {
    const rand = mulberry32(randomSeed());
    return Array.from({ length: BURST_COUNT }, (_, i) => ({
      key: `burst-${i}`,
      x: (rand() - 0.5) * 300,
      y: (rand() - 0.5) * 340,
      rotate: (rand() - 0.5) * 70,
      scale: 0.8 + rand() * 0.4,
    }));
  });

  const scope = useSequence(() => {
    const seq: AnimationSequence = [
      // Ring rushes in from the distance, blurred, and spins.
      [
        "[data-ring-stage]",
        {
          opacity: [0, 1],
          scale: [0.45, 1],
          filter: ["blur(10px)", "blur(0px)"],
        },
        { duration: 0.7, ease: [0.16, 1, 0.3, 1], at: 0 },
      ],
      [
        "[data-ring-stage]",
        { rotate: [-9, 5, -3] },
        { duration: 1.7, ease: "easeInOut", at: 0 },
      ],
      [
        "[data-ring]",
        { rotateX: [-7, -7], rotateY: [140, -250] },
        { duration: 1.75, ease: [0.3, 0.6, 0.25, 1], at: 0 },
      ],
      // Cards drop out of the ring until one is left in the middle.
      [
        "[data-ring-card]",
        { opacity: [1, 0] },
        {
          duration: 0.18,
          at: 1.35,
          delay: (i: number) => ((i * 7) % RING_COUNT) * 0.03,
        },
      ],
      [
        "[data-hero]",
        { opacity: [0, 1], scale: [1.15, 1] },
        { duration: 0.3, ease: "easeOut", at: 1.55 },
      ],
      [
        "[data-hero]",
        { scale: [1, 0.62], rotate: [0, -4] },
        { duration: 0.45, ease: [0.65, 0, 0.35, 1], at: 1.85 },
      ],
      // Burst into a loose pile of 16.
      ["[data-hero]", { opacity: 0 }, { duration: 0.05, at: 2.55 }],
    ];
    burst.forEach((b, i) => {
      seq.push([
        `[data-burst="${i}"]`,
        {
          opacity: [1, 1, 0],
          x: [0, b.x],
          y: [0, b.y],
          rotate: [-4, b.rotate],
          scale: [0.62, b.scale * 0.75],
        },
        {
          duration: 0.5,
          ease: [0.16, 1, 0.3, 1],
          opacity: { duration: 0.5, times: [0, 0.75, 1] },
          at: 2.55 + i * 0.008,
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
            <CardFace
              key={key}
              data-ring-card
              className={fx.ringCard}
              style={
                {
                  transform: `rotateY(${(360 / RING_COUNT) * i}deg) translateZ(var(--ring-r))`,
                } as CSSProperties
              }
            />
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
  yUp: number;
  yDown: number;
  rotate: number;
  rotateX: number;
  rotateY: number;
  brightness: number;
  delay: number;
}

function buildShards(seed: number): Shard[] {
  const rand = mulberry32(seed);
  const cols = 4;
  const rows = 6;
  // Impact point, slightly above centre like a tap on the card.
  const ix = 52;
  const iy = 44;
  const grid: Array<Array<[number, number]>> = [];
  for (let r = 0; r <= rows; r++) {
    const row: Array<[number, number]> = [];
    for (let c = 0; c <= cols; c++) {
      const edgeX = c === 0 || c === cols;
      const edgeY = r === 0 || r === rows;
      const jx = edgeX ? 0 : (rand() - 0.5) * (100 / cols) * 0.7;
      const jy = edgeY ? 0 : (rand() - 0.5) * (100 / rows) * 0.7;
      row.push([(c / cols) * 100 + jx, (r / rows) * 100 + jy]);
    }
    grid.push(row);
  }

  const shards: Shard[] = [];
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const a = grid[r][c];
      const b = grid[r][c + 1];
      const d = grid[r + 1][c];
      const e = grid[r + 1][c + 1];
      const tris =
        rand() > 0.5
          ? [
              [a, b, e],
              [a, e, d],
            ]
          : [
              [a, b, d],
              [b, e, d],
            ];
      for (const tri of tris) {
        const cx = (tri[0][0] + tri[1][0] + tri[2][0]) / 3;
        const cy = (tri[0][1] + tri[1][1] + tri[2][1]) / 3;
        const dx = cx - ix;
        const dy = cy - iy;
        const len = Math.hypot(dx, dy) || 1;
        const force = 140 + rand() * 170;
        shards.push({
          points: tri.map(([x, y]) => `${x}% ${y}%`).join(", "),
          origin: `${cx}% ${cy}%`,
          x: (dx / len) * force,
          yUp: (dy / len) * force * 0.55 - 30 - rand() * 40,
          yDown: (dy / len) * force + 180 + rand() * 120,
          rotate: (rand() - 0.5) * 300,
          rotateX: (rand() - 0.5) * 360,
          rotateY: (rand() - 0.5) * 360,
          brightness: 0.75 + rand() * 0.9,
          delay: (len / 60) * 0.06,
        });
      }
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
    const T = {
      flip: 0.85,
      settle: 1.5,
      shine: 1.75,
      flare: 2.25,
      shatter: 2.6,
      appear: 3.05,
      grow: 3.55,
      spin: 4.85,
    };
    const seq: AnimationSequence = [
      // Small, tilted, bobbing card.
      [
        "[data-card]",
        { opacity: [0, 1] },
        { duration: 0.25, ease: "easeOut", at: 0 },
      ],
      [
        "[data-card]",
        {
          scale: [0.3, 0.34],
          rotateZ: [-16, -9, -14],
          rotateY: [26, 14, 22],
          y: [40, 26, 34],
        },
        { duration: T.flip, ease: "easeInOut", at: 0 },
      ],
      // Fast flip while flying at the camera.
      [
        "[data-card]",
        {
          scale: [0.34, 1.12],
          rotateZ: [-14, 4],
          rotateY: [22, 360],
          rotateX: [0, -14, 0],
          y: [34, -6],
        },
        { duration: 0.65, ease: [0.55, 0, 0.25, 1], at: T.flip },
      ],
      // Settle with a little spring.
      [
        "[data-card]",
        { scale: 1, rotateZ: 0, y: 0 },
        { type: "spring", bounce: 0.35, duration: 0.5, at: T.settle },
      ],
      // Shine sweep across the face.
      [
        "[data-shine]",
        { x: ["-130%", "130%"] },
        { duration: 0.55, ease: "easeInOut", at: T.shine },
      ],
      // Charge up, then the diagonal flare.
      [
        "[data-card-front]",
        { filter: ["brightness(1)", "brightness(1.9)"] },
        { duration: 0.4, ease: "easeIn", at: T.flare - 0.05 },
      ],
      [
        "[data-flare]",
        { opacity: [0, 1, 0.8], scaleX: [0.1, 1.5], x: [-40, 20] },
        { duration: 0.35, ease: "easeOut", at: T.flare },
      ],
      // Shatter.
      ["[data-card]", { opacity: 0 }, { duration: 0.01, at: T.shatter }],
      ["[data-shatter]", { opacity: 1 }, { duration: 0.01, at: T.shatter }],
      [
        "[data-flare]",
        { opacity: [0.8, 0], scaleX: [1.5, 2.2] },
        { duration: 0.4, ease: "easeOut", at: T.shatter },
      ],
      [
        "[data-flash]",
        { opacity: [0, 1, 0], scale: [0.5, 1.6] },
        { duration: 0.42, ease: "easeOut", at: T.shatter - 0.03 },
      ],
      // Objekt fades in blurred and glowing, grows, then turns once.
      [
        "[data-result]",
        {
          opacity: [0, 1],
          scale: [0.38, 0.46],
          filter: ["blur(16px) brightness(1.8)", "blur(0px) brightness(1)"],
        },
        { duration: 0.6, ease: "easeOut", at: T.appear },
      ],
      [
        "[data-result]",
        { scale: [0.46, 1] },
        { duration: 1, ease: [0.33, 1, 0.68, 1], at: T.grow },
      ],
    ];

    shards.forEach((s, i) => {
      seq.push([
        `[data-shard="${i}"]`,
        {
          x: [0, s.x * 0.7, s.x],
          y: [0, s.yUp, s.yDown],
          rotate: [0, s.rotate],
          rotateX: [0, s.rotateX],
          rotateY: [0, s.rotateY],
          opacity: [1, 0.9, 0],
        },
        {
          duration: 0.8,
          ease: [0.2, 0.7, 0.4, 1],
          at: T.shatter + s.delay,
        },
      ]);
    });

    if (!broken) {
      seq.push([
        "[data-result-card]",
        { rotateY: [0, 360] },
        { duration: 1.05, ease: [0.65, 0, 0.35, 1], at: T.spin },
      ]);
      seq.push([
        "[data-result-glow]",
        { opacity: [0.55, 1, 0.75], scale: [1, 1.06, 1] },
        { duration: 0.6, ease: "easeOut", at: T.spin + 1.1 },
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
