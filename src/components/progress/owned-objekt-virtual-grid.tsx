"use client";

import { useVirtualizer } from "@tanstack/react-virtual";
import { useCallback, useLayoutEffect, useRef, useState } from "react";
import type { OwnedObjekt } from "@/lib/owned-objekt-params";
import { cn } from "@/lib/utils";
import { OwnedObjektCard } from "./owned-objekt-card";

// A wallet can hold 100k objekts: only the rows near the screen are drawn.
// Rows kept drawn past each edge, so a quick scroll rarely shows a gap.
const OVERSCAN_ROWS = 4;
// A card is 11:17; under it go its member line and the gap to the next row.
// Only a first guess: the real height is measured from a drawn row.
const CARD_RATIO = 17 / 11;
const ROW_EXTRA_PX = 26;
const FALLBACK_ROW_PX = 280;

interface Props {
  objekts: OwnedObjekt[];
  perRow: number;
  gridStyle: { gridTemplateColumns: string };
  onOpen: (objekt: OwnedObjekt) => void;
  className?: string;
}

export function OwnedObjektVirtualGrid({
  objekts,
  perRow,
  gridStyle,
  onOpen,
  className,
}: Props) {
  const listRef = useRef<HTMLDivElement>(null);
  const [scroller, setScroller] = useState<Element | null>(null);
  // Where the list starts in the scroller's content: the tab's filters and
  // summary sit above it, and their height changes.
  const [scrollMargin, setScrollMargin] = useState(0);
  const [width, setWidth] = useState(0);
  const [rowHeight, setRowHeight] = useState<number | null>(null);

  useLayoutEffect(() => {
    const list = listRef.current;
    if (!list) return;
    const container = scrollContainerOf(list);
    setScroller(container);
    if (!container) return;
    const measure = () => {
      const offset =
        list.getBoundingClientRect().top -
        container.getBoundingClientRect().top +
        container.scrollTop;
      setScrollMargin((prev) =>
        Math.abs(prev - offset) < 0.5 ? prev : offset,
      );
      setWidth(list.clientWidth);
    };
    measure();
    // Anything above the list growing moves it: the scroller's content
    // changes height then, so watching that catches every case.
    const observer = new ResizeObserver(measure);
    observer.observe(list);
    for (const child of container.children) observer.observe(child);
    return () => observer.disconnect();
  }, []);

  // Every row is as tall as the others (the last one's cards are the same
  // size), so one drawn row gives the height of all of them.
  const observeRow = useCallback((node: HTMLDivElement | null) => {
    if (!node) return;
    const observer = new ResizeObserver(() => {
      const height = node.offsetHeight;
      if (height > 0) {
        setRowHeight((prev) =>
          prev !== null && Math.abs(prev - height) < 0.5 ? prev : height,
        );
      }
    });
    observer.observe(node);
    return () => observer.disconnect();
  }, []);

  const estimate =
    rowHeight ??
    (width > 0
      ? (width / perRow) * CARD_RATIO + ROW_EXTRA_PX
      : FALLBACK_ROW_PX);

  const virtualizer = useVirtualizer({
    count: Math.ceil(objekts.length / perRow),
    getScrollElement: () => scroller,
    estimateSize: () => estimate,
    overscan: OVERSCAN_ROWS,
    scrollMargin,
  });

  // The virtualizer keeps the sizes it worked out: a new row height (a
  // resize, another cards-per-row) has to be handed to it.
  // biome-ignore lint/correctness/useExhaustiveDependencies: `estimate` is the trigger; measure() reads it through estimateSize.
  useLayoutEffect(() => {
    virtualizer.measure();
  }, [virtualizer, estimate]);

  return (
    <div
      ref={listRef}
      className={cn("relative w-full", className)}
      style={{ height: virtualizer.getTotalSize() }}
    >
      {virtualizer.getVirtualItems().map((row) => {
        const start = row.index * perRow;
        return (
          <div
            key={row.key}
            ref={observeRow}
            className="absolute top-0 left-0 grid w-full gap-1 pb-1 sm:gap-2 sm:pb-2"
            style={{
              ...gridStyle,
              transform: `translateY(${row.start - scrollMargin}px)`,
            }}
          >
            {objekts.slice(start, start + perRow).map((objekt) => (
              <OwnedObjektCard
                key={objekt.objektId}
                objekt={objekt}
                priority={row.index < 2}
                onOpen={onOpen}
              />
            ))}
          </div>
        );
      })}
    </div>
  );
}

/** The nearest ancestor that scrolls, or null for the viewport. */
function scrollContainerOf(element: Element): Element | null {
  for (let node = element.parentElement; node; node = node.parentElement) {
    const { overflowY } = getComputedStyle(node);
    if (overflowY === "auto" || overflowY === "scroll") return node;
  }
  return null;
}
