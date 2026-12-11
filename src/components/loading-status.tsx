"use client";

import { useEffect, useState } from "react";
import { cn } from "@/lib/utils";

/**
 * Loading indicators from transitions.dev: the matrix dot loader and
 * thinking states. Styles live in globals.css (.t-matrix, .t-think).
 */

// Keep in step with --matrix-cycle and --think-* in globals.css.
const MATRIX_CYCLE = 1200;
const THINK_HOLD = 2000;
const THINK_SWAP = 150;
const THINK_GAP = 50;

const CORNERS = [0, 3, 12, 15];
// Clockwise perimeter without the corners.
const RING = [1, 2, 7, 11, 14, 13, 8, 4];

/**
 * A 4×4 dot loader, the "orbit" variant with rounded corners: a pulse
 * travels around the ring while the centre holds still. 14px square, so
 * it sits on a line of small text.
 */
export function MatrixLoader({ className }: { className?: string }) {
  return (
    <span aria-hidden className={cn("t-matrix", className)}>
      {Array.from({ length: 16 }, (_, idx) => {
        if (CORNERS.includes(idx)) {
          // biome-ignore lint/suspicious/noArrayIndexKey: fixed dot grid
          return <i key={idx} className="is-gap" />;
        }
        const k = RING.indexOf(idx);
        if (k === -1) {
          // biome-ignore lint/suspicious/noArrayIndexKey: fixed dot grid
          return <i key={idx} className="is-still" />;
        }
        return (
          <i
            // biome-ignore lint/suspicious/noArrayIndexKey: fixed dot grid
            key={idx}
            style={
              {
                "--d": Math.round(k * (MATRIX_CYCLE / 8)),
              } as React.CSSProperties
            }
          />
        );
      })}
    </span>
  );
}

type Line = {
  key: number;
  text: string;
  phase: "enter-start" | "live" | "exit";
};

/**
 * A status line that narrates a wait: each state shimmers for a moment,
 * then swaps up to the next. Stops on the last state unless `loop`, so a
 * long wait doesn't cycle back to its first step. Restarts when the
 * states change.
 */
export function ThinkingStatus({
  states,
  loop = false,
  className,
}: {
  states: string[];
  loop?: boolean;
  className?: string;
}) {
  const id = states.join("\n");
  const [lines, setLines] = useState<Line[]>(() => [
    { key: 0, text: states[0] ?? "", phase: "live" },
  ]);

  useEffect(() => {
    const list = id.split("\n");
    let index = 0;
    let key = 0;
    const timers: ReturnType<typeof setTimeout>[] = [];
    const later = (fn: () => void, ms: number) => {
      timers.push(setTimeout(fn, ms));
    };

    setLines([{ key, text: list[0] ?? "", phase: "live" }]);

    const step = () => {
      if (list.length < 2 || (!loop && index >= list.length - 1)) return;
      later(() => {
        index = (index + 1) % list.length;
        key += 1;
        const entering = key;
        setLines((prev) => [
          ...prev.map((line) => ({ ...line, phase: "exit" as const })),
          { key: entering, text: list[index], phase: "enter-start" },
        ]);
        // Let the enter-start pose paint before releasing it to animate.
        later(() => {
          setLines((prev) =>
            prev.map((line) =>
              line.key === entering ? { ...line, phase: "live" } : line,
            ),
          );
        }, THINK_GAP);
        later(() => {
          setLines((prev) => prev.filter((line) => line.phase !== "exit"));
          step();
        }, THINK_SWAP + THINK_GAP);
      }, THINK_HOLD);
    };
    step();

    return () => {
      for (const timer of timers) clearTimeout(timer);
    };
  }, [id, loop]);

  const current = lines[lines.length - 1]?.text ?? "";

  return (
    <span className={cn("t-think", className)}>
      <span className="sr-only" role="status">
        {current}
      </span>
      <span className="t-think-sizer" aria-hidden>
        {states.map((state) => (
          <span key={state}>{state}</span>
        ))}
      </span>
      {lines.map((line) => (
        <span
          key={line.key}
          aria-hidden
          data-text={line.text}
          className={cn(
            "t-think-text",
            line.phase === "exit" && "is-exit",
            line.phase === "enter-start" && "is-enter-start",
          )}
        >
          {line.text}
        </span>
      ))}
    </span>
  );
}

/** A loader and a thinking line, side by side. */
export function LoadingStatus({
  states,
  loop,
  className,
}: {
  states: string[];
  loop?: boolean;
  className?: string;
}) {
  return (
    <span className={cn("inline-flex items-center gap-2", className)}>
      <MatrixLoader />
      <ThinkingStatus states={states} loop={loop} />
    </span>
  );
}
