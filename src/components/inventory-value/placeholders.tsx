import { LoadingStatus } from "@/components/loading-status";
import { cn } from "@/lib/utils";
import { LegendKey, LINE_KEYS } from "./shared";

/**
 * Placeholders shaped exactly like the text they stand in for: the sample
 * text is laid out in the same font classes but drawn transparent on a
 * muted block, so a line keeps its real height and roughly its width, and
 * nothing moves when the real text arrives. Used by the loading skeleton
 * and, inside the loaded page, by the parts that wait on price history.
 */
export function Ghost({
  text,
  className,
  pulse,
}: {
  text: string;
  className?: string;
  /** Pulse on its own: for placeholders outside the skeleton, which pulses. */
  pulse?: boolean;
}) {
  return (
    <span
      aria-hidden
      className={cn(
        "t-bone select-none rounded-[4px] bg-muted text-transparent",
        pulse && "t-bone-pulse",
        className,
      )}
    >
      {text}
    </span>
  );
}

/** A card thumbnail's placeholder, the same size as Thumb. */
export function ThumbGhost({
  className,
  pulse,
}: {
  className?: string;
  pulse?: boolean;
}) {
  return (
    <span
      aria-hidden
      className={cn(
        "t-bone block aspect-[5.5/8.5] shrink-0 rounded-[3px] bg-muted",
        pulse && "t-bone-pulse",
        className,
      )}
    />
  );
}

/**
 * A "Change in …" row (ChangeRow) while the history loads: its key is
 * drawn already, only the figures wait.
 */
export function ChangeRowGhost({
  line,
  pulse,
}: {
  line: keyof typeof LINE_KEYS;
  pulse?: boolean;
}) {
  const { label, color } = LINE_KEYS[line];
  return (
    <div className="flex items-baseline justify-between gap-3 text-base">
      <span className="text-muted-foreground">
        <LegendKey color={color} label={label} dashed={line === "today"} />
      </span>
      <span className="flex items-baseline gap-2">
        <Ghost text="▲ 0.0%" className="text-lg font-semibold" pulse={pulse} />
        <Ghost text="+MYR 000" pulse={pulse} />
      </span>
    </div>
  );
}

/** A highlight row (Highlight) whose objekt and value are still loading. */
export function HighlightGhost({
  label,
  pulse,
}: {
  label: string;
  pulse?: boolean;
}) {
  return (
    <li>
      <div className="-mx-2 flex w-[calc(100%+1rem)] items-center gap-3 px-2 py-1">
        <ThumbGhost className="w-8" pulse={pulse} />
        <span className="min-w-0 flex-1">
          <span className="block text-xs text-muted-foreground">{label}</span>
          <span className="block text-sm">
            <Ghost text="SeoYeon D2 000Z" pulse={pulse} />
          </span>
        </span>
        <Ghost
          text="MYR 0.00"
          className="text-sm font-semibold"
          pulse={pulse}
        />
      </div>
    </li>
  );
}

/** A highlight row with nothing to show, the same height as a real one. */
export function HighlightEmpty({
  label,
  note,
}: {
  label: string;
  note: string;
}) {
  return (
    <li>
      <div className="-mx-2 flex w-[calc(100%+1rem)] items-center gap-3 px-2 py-1">
        <span className="block aspect-[5.5/8.5] w-8 shrink-0 rounded-[3px] border border-dashed border-border" />
        <span className="min-w-0 flex-1">
          <span className="block text-xs text-muted-foreground">{label}</span>
          <span className="block truncate text-sm text-muted-foreground">
            {note}
          </span>
        </span>
      </div>
    </li>
  );
}

/**
 * The chart legend while the history loads: both keys, drawn already. (If
 * transfers then fail to load, the wallet's key goes.)
 */
export function LegendKeys() {
  return (
    <>
      <LegendKey {...LINE_KEYS.wallet} />
      <LegendKey {...LINE_KEYS.today} dashed />
    </>
  );
}

// ValueLine's frame: five gridlines over the plot, value labels on the
// right, dates along the bottom.
// Measured off the real chart at its default height, so the lines stay put
// when it draws over them.
const GRIDLINES = [11, 66, 121, 176, 231];
const PLOT_LEFT = 22;
const PLOT_RIGHT = 82;
const DATE_LABELS = 6;

/**
 * The chart's placeholder, ValueLine's default height: its gridlines drawn
 * already, with the axis labels waiting. With `status`, says what's
 * loading in the middle.
 */
export function ChartGhost({
  pulse,
  status,
}: {
  pulse?: boolean;
  status?: string[];
}) {
  return (
    <div className="relative h-[260px]">
      <div aria-hidden className="absolute inset-0">
        {GRIDLINES.map((top) => (
          <div key={top} className="absolute right-0 left-0" style={{ top }}>
            <div
              className="border-t border-white/[0.06]"
              style={{ marginLeft: PLOT_LEFT, marginRight: PLOT_RIGHT }}
            />
            <Ghost
              text="MYR 000.00K"
              pulse={pulse}
              className="absolute top-0 right-0 -translate-y-1/2 text-xs"
            />
          </div>
        ))}
        <div
          className="absolute bottom-1 left-0 flex justify-between"
          style={{ right: PLOT_RIGHT }}
        >
          {Array.from({ length: DATE_LABELS }, (_, i) => (
            // biome-ignore lint/suspicious/noArrayIndexKey: fixed placeholder labels
            <Ghost key={i} text="Nov 00" pulse={pulse} className="text-xs" />
          ))}
        </div>
      </div>
      {status && (
        <div
          className="absolute inset-0 flex items-center justify-center pb-6"
          style={{ paddingLeft: PLOT_LEFT, paddingRight: PLOT_RIGHT }}
        >
          {/* On the card's colour, so no gridline runs through it. */}
          <LoadingStatus
            states={status}
            className="rounded-md bg-card px-3 py-1 text-sm"
          />
        </div>
      )}
    </div>
  );
}

/** A row in the "Biggest moves" lists (MoverList). */
export function MoverRowGhost({ pulse }: { pulse?: boolean }) {
  return (
    <li>
      <div className="-mx-1 flex w-[calc(100%+0.5rem)] items-center gap-2 p-1">
        <ThumbGhost className="w-7" pulse={pulse} />
        <div className="min-w-0 flex-1">
          <p className="text-xs font-medium">
            <Ghost text="SeoYeon D2 000Z" pulse={pulse} />
          </p>
          <p className="text-xs">
            <Ghost text="MYR 0.00 → MYR 0.00" pulse={pulse} />
          </p>
        </div>
        <Ghost
          text="+MYR 0.00"
          className="text-xs font-semibold"
          pulse={pulse}
        />
      </div>
    </li>
  );
}
