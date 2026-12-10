"use client";

import Link from "next/link";
import type { ProgressRollup } from "@/lib/progress/types";
import { sectionHref } from "@/lib/sections";
import { cn } from "@/lib/utils";
import { MemberProgressCard } from "./member-progress-card";

export type MemberSort = "progress" | "roster";

type MemberEntry = {
  member: string;
  rollups: ProgressRollup[];
  owned: number;
  total: number;
};

function entries(members: Map<string, ProgressRollup[]>): MemberEntry[] {
  return [...members.entries()].map(([member, rollups]) => ({
    member,
    rollups,
    owned: rollups.reduce((s, r) => s + r.owned, 0),
    total: rollups.reduce((s, r) => s + r.total, 0),
  }));
}

const share = (e: MemberEntry) => (e.total > 0 ? e.owned / e.total : 0);

/**
 * One artist on the Grids tab. The members someone has started come first,
 * as full cards (by progress, or in roster order); everyone still at zero
 * folds into a row of small avatars, so a collection of a few members isn't
 * buried under a wall of 0% cards.
 */
export function ArtistProgress({
  artist,
  label,
  members,
  nickname,
  memberImages,
  sort,
}: {
  artist: string;
  /** Shown when more than one artist is on screen. */
  label?: string;
  /** In roster order. */
  members: Map<string, ProgressRollup[]>;
  nickname: string;
  memberImages: Record<string, string>;
  sort: MemberSort;
}) {
  const all = entries(members);
  const started = all.filter((e) => e.owned > 0);
  const untouched = all.filter((e) => e.owned === 0);
  if (sort === "progress") {
    // Stable: ties keep roster order.
    started.sort((a, b) => share(b) - share(a) || b.owned - a.owned);
  }
  const owned = all.reduce((s, e) => s + e.owned, 0);
  const total = all.reduce((s, e) => s + e.total, 0);

  return (
    <section className="space-y-3">
      <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
        {label ? (
          <h2 className="text-sm font-semibold tracking-wide text-muted-foreground uppercase">
            {label}
          </h2>
        ) : (
          <span />
        )}
        <p className="text-sm text-muted-foreground tabular-nums">
          <span className="font-semibold text-foreground">
            {started.length}
          </span>{" "}
          of {all.length} members started ·{" "}
          <span className="font-semibold text-foreground">
            {owned.toLocaleString()}
          </span>{" "}
          / {total.toLocaleString()} objekts
        </p>
      </div>

      {started.length > 0 ? (
        <div className="grid grid-cols-2 gap-3 md:grid-cols-3 lg:grid-cols-4">
          {started.map((e) => (
            <MemberProgressCard
              key={e.member}
              nickname={nickname}
              member={e.member}
              artist={artist}
              rollups={e.rollups}
              imageUrl={memberImages[`${artist}|${e.member}`]}
            />
          ))}
        </div>
      ) : (
        <p className="rounded-lg border border-dashed border-border px-4 py-6 text-center text-sm text-muted-foreground">
          Nothing collected here yet
          {all.length > 0 ? ": pick a member below to see their objekts." : "."}
        </p>
      )}

      {untouched.length > 0 && (
        <div className="space-y-2">
          <p className="text-xs font-medium text-muted-foreground">
            Not started ({untouched.length})
          </p>
          <ul className="flex flex-wrap gap-2">
            {untouched.map((e) => (
              <li key={e.member}>
                <MemberChip
                  nickname={nickname}
                  member={e.member}
                  total={e.total}
                  imageUrl={memberImages[`${artist}|${e.member}`]}
                />
              </li>
            ))}
          </ul>
        </div>
      )}
    </section>
  );
}

function MemberChip({
  nickname,
  member,
  total,
  imageUrl,
}: {
  nickname: string;
  member: string;
  total: number;
  imageUrl?: string;
}) {
  return (
    <Link
      href={sectionHref(
        `/collection/${encodeURIComponent(nickname)}/${encodeURIComponent(member)}`,
        { currentSection: "collect" },
      )}
      title={`${member}: 0 of ${total.toLocaleString()}`}
      className="flex items-center gap-2 rounded-full border border-border bg-card py-1 pr-3 pl-1 text-sm transition-colors hover:border-white/40"
    >
      {imageUrl ? (
        // biome-ignore lint/performance/noImgElement: small remote member portraits
        <img
          src={imageUrl}
          alt=""
          loading="lazy"
          className="size-7 rounded-full object-cover object-top"
        />
      ) : (
        <span
          className={cn(
            "flex size-7 items-center justify-center rounded-full bg-muted",
            "text-xs font-bold text-muted-foreground select-none",
          )}
        >
          {member.charAt(0)}
        </span>
      )}
      {member}
    </Link>
  );
}
