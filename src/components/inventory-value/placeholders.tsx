import { cn } from "@/lib/utils";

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
        "select-none rounded-[4px] bg-muted text-transparent",
        pulse && "animate-pulse",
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
        "block aspect-[5.5/8.5] shrink-0 rounded-[3px] bg-muted",
        pulse && "animate-pulse",
        className,
      )}
    />
  );
}

/** A "Change in …" row (ChangeRow) while the history loads. */
export function ChangeRowGhost({
  label,
  pulse,
}: {
  label: string;
  pulse?: boolean;
}) {
  return (
    <div className="flex items-baseline justify-between gap-3 text-base">
      <span className="flex items-center gap-1.5 text-muted-foreground">
        <span className="w-5 shrink-0 border-t-2 border-muted" />
        {label}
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

/** The chart legend's two keys while it's unknown which lines will draw. */
export function LegendGhost({ pulse }: { pulse?: boolean }) {
  return (
    <>
      <Ghost text="— Your wallet" pulse={pulse} />
      <Ghost text="--- Current collection" pulse={pulse} />
    </>
  );
}

/** The chart's placeholder: ValueLine's default height. */
export function ChartGhost({ pulse }: { pulse?: boolean }) {
  return (
    <div
      aria-hidden
      className={cn(
        "h-[260px] rounded-md bg-muted/60",
        pulse && "animate-pulse",
      )}
    />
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
