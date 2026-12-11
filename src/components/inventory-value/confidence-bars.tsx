import type { ValueTier } from "@/lib/inventory-value";
import { cn } from "@/lib/utils";
import { CONFIDENCE } from "./derive";

/**
 * Signal-strength bars: how many people are selling, so how sure the price
 * is. Nothing when that wasn't checked.
 */
export function ConfidenceBars({
  tier,
  className,
  withLabel,
}: {
  tier: ValueTier;
  className?: string;
  withLabel?: boolean;
}) {
  if (tier === "unchecked") return null;
  const { bars, label, hint, color } = CONFIDENCE[tier];
  return (
    <span
      className={cn("inline-flex items-center gap-1.5", className)}
      title={`${label}: ${hint}`}
    >
      <span aria-hidden className="inline-flex h-2.5 items-end gap-[2px]">
        {[1, 2, 3].map((n) => (
          <span
            key={n}
            className={cn(
              "w-[3px] rounded-[1px]",
              n > bars && "bg-current opacity-20",
            )}
            style={{
              height: `${n * 33}%`,
              backgroundColor: n <= bars ? color : undefined,
            }}
          />
        ))}
      </span>
      {withLabel ? (
        <span className="text-xs font-medium" style={{ color }}>
          {label}
        </span>
      ) : (
        <span className="sr-only">{label}</span>
      )}
    </span>
  );
}
