"use client";

import Link from "next/link";
import type { CSSProperties } from "react";
import { darken, lighten } from "@/lib/color-utils";
import { getMemberColor } from "@/lib/member-colors";
import type { ProgressRollup } from "@/lib/progress/types";
import { sectionHref } from "@/lib/sections";
import { cn } from "@/lib/utils";

interface Props {
  nickname: string;
  rollups: ProgressRollup[];
  member: string;
  artist: string;
  imageUrl?: string;
}

function progressPercent(owned: number, total: number) {
  if (total <= 0) return { width: 0, label: "0%" };
  if (owned >= total) return { width: 100, label: "100%" };

  const raw = (owned / total) * 100;
  const capped = Math.min(raw, 99.9);
  return {
    width: capped,
    label: `${capped.toFixed(1)}%`,
  };
}

export function MemberProgressCard({
  nickname,
  rollups,
  member,
  artist,
  imageUrl,
}: Props) {
  const owned = rollups.reduce((s, r) => s + r.owned, 0);
  const total = rollups.reduce((s, r) => s + r.total, 0);
  const complete = total > 0 && owned >= total;
  const pct = progressPercent(owned, total);
  // Owned / total per class, the classes they've started first.
  const byClass = new Map<string, { owned: number; total: number }>();
  for (const r of rollups) {
    const c = byClass.get(r.class) ?? { owned: 0, total: 0 };
    c.owned += r.owned;
    c.total += r.total;
    byClass.set(r.class, c);
  }
  const classes = [...byClass.entries()]
    .map(([name, c]) => ({ name, ...c }))
    .sort(
      (a, b) => Number(b.owned > 0) - Number(a.owned > 0) || b.total - a.total,
    );
  const memberColor = getMemberColor(artist, member);
  const completeStyle: CSSProperties | undefined = memberColor
    ? ({
        "--progress-complete-c1": memberColor,
        "--progress-complete-c2": lighten(memberColor, 0.55),
        "--progress-complete-c3": darken(memberColor, 0.35),
      } as CSSProperties)
    : undefined;

  return (
    <Link
      className="block h-full"
      href={sectionHref(
        `/collection/${encodeURIComponent(nickname)}/${encodeURIComponent(member)}`,
        { currentSection: "collect" },
      )}
    >
      <div className="t-progress-card flex h-full flex-col gap-3 rounded-lg border border-border bg-card p-4 transition-colors hover:border-white/40">
        <div className="flex items-center gap-3">
          {imageUrl ? (
            <div className="relative size-12 shrink-0 overflow-hidden rounded-full">
              {/* biome-ignore lint/performance/noImgElement: Member portrait sources are already small remote assets. */}
              <img
                src={imageUrl}
                alt={member}
                loading="lazy"
                className="h-full w-full object-cover object-top"
              />
            </div>
          ) : (
            <div className="flex size-12 shrink-0 items-center justify-center rounded-full bg-muted text-xs font-bold text-muted-foreground select-none">
              {member.charAt(0)}
            </div>
          )}
          <div className="min-w-0 flex-1">
            <p className="truncate font-semibold">{member}</p>
            <p className="text-xs text-muted-foreground tabular-nums">
              {owned.toLocaleString()} / {total.toLocaleString()} objekts
            </p>
          </div>
          <p className="text-xl font-bold tracking-[-0.02em] tabular-nums">
            {pct.label}
          </p>
        </div>
        <div className="h-2 overflow-hidden rounded-full bg-muted">
          <div
            className={cn(
              "h-full rounded-full transition-all",
              complete
                ? "t-progress-complete"
                : cn("t-progress-hover-shimmer", !memberColor && "bg-primary"),
            )}
            style={{
              width: `${pct.width}%`,
              backgroundColor: complete ? undefined : memberColor,
              ...(complete ? completeStyle : undefined),
            }}
          />
        </div>
        {classes.length > 0 && (
          <ul className="flex flex-wrap gap-x-3 gap-y-1 text-xs text-muted-foreground tabular-nums">
            {classes.map((c) => (
              <li key={c.name}>
                {c.name}{" "}
                <span className={cn(c.owned > 0 && "text-foreground")}>
                  {c.owned}
                </span>
                /{c.total}
              </li>
            ))}
          </ul>
        )}
      </div>
    </Link>
  );
}
