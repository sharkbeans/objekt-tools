"use client";

import { useQuery } from "@tanstack/react-query";
import { InfoIcon } from "lucide-react";
import { Fragment, useEffect, useMemo, useState } from "react";
import { toast } from "sonner";
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import { shareOrDownloadBlob } from "@/lib/download-canvas";
import type { Edition } from "@/lib/edition";
import { getCollectionEdition } from "@/lib/edition";
import { formatAge } from "@/lib/match/captures";
import {
  buildRankLadder,
  type LadderRung,
} from "@/lib/progress/grid-rank-ladder";
import type { ProgressCollection } from "@/lib/progress/types";
import { isReprint } from "@/lib/reprint";
import { sectionAbsoluteUrl } from "@/lib/sections";
import { cn } from "@/lib/utils";
import { GridBoard } from "./grid-board";
import { ObjektScanStatus } from "./objekt-scan-status";
import { ShareButton } from "./share-dialog";

interface Props {
  member: string;
  season: string;
  /** The season Cosmo is still ranking, where grids-to-rank milestones apply. */
  isCurrentSeason: boolean;
  collections: ProgressCollection[];
  address: string;
  nickname: string;
  viewConsumed: boolean;
  ownershipLoaded: boolean;
  tradabilityLoaded: boolean;
}

interface GridRankResponse {
  count: number;
  rank: number | null;
  totalCrafters: number;
  percentile: number | null;
  /** Missing from responses served before milestones shipped. */
  gridsTo?: { rank: number; needed: number }[];
  /** Counts at #1/#3/#10 for the tooltip's ladder; missing from old responses. */
  ladder?: LadderRung[];
  /** When the server read these counts (epoch ms); also missing from old responses. */
  updatedAt?: number;
}

const EDITIONS: Edition[] = [1, 2, 3];

/** "3 more grids to #10": the nearest milestone, which the API lists first. */
function formatNextMilestone(next: { rank: number; needed: number }) {
  const grids = next.needed === 1 ? "grid" : "grids";
  return `${next.needed} more ${grids} to #${next.rank}`;
}

/**
 * Rank tag tier for the top-10 leaderboard shimmer: #1 gold, #2 silver,
 * #3-10 bronze (same t-serial-rare sweep as the objekt low-serial badges,
 * just a wider bronze band since a rank of 10 is still noteworthy).
 */
function rankTierClass(rank: number) {
  if (rank === 1) return " t-serial-rare t-serial-gold";
  if (rank === 2) return " t-serial-rare t-serial-silver";
  if (rank <= 10) return " t-serial-rare t-serial-bronze";
  return "";
}

type GridRankProps = {
  address: string;
  nickname: string;
  member: string;
  season: string;
  /** The season still being ranked: refreshed every minute while open. */
  isCurrentSeason: boolean;
};

/**
 * The viewer's grid rank for one season. The rank badge and the milestone
 * line both read it, and React Query shares the one request between them.
 */
/**
 * When to ask for the current season's board again. The server serves a due
 * board once more while it reloads in the background, so a response can be
 * well over a minute old: ask again shortly to pick up the fresh list rather
 * than showing the old one for a whole minute. Otherwise follow the server's
 * one-minute refresh, timed from when the counts were read.
 */
function nextRankRefetchMs(
  updatedAt: number | undefined,
  now = Date.now(),
): number {
  if (updatedAt === undefined) return 60_000;
  return Math.max(10_000, updatedAt + 65_000 - now);
}

function useGridRank({
  address,
  nickname,
  member,
  season,
  isCurrentSeason,
}: GridRankProps) {
  const [clientReady, setClientReady] = useState(false);
  useEffect(() => setClientReady(true), []);

  const rankQuery = useQuery<GridRankResponse>({
    queryKey: [
      "grid-rank",
      "address",
      address.toLowerCase(),
      member,
      season,
      isCurrentSeason,
    ],
    queryFn: async () => {
      const params = new URLSearchParams({ season });
      if (isCurrentSeason) params.set("current", "1");
      const res = await fetch(
        `/api/progress/${encodeURIComponent(nickname)}/${encodeURIComponent(member)}/grid-rank?${params}`,
      );
      if (!res.ok) throw new Error("Failed to load grid rank");
      return res.json();
    },
    // The current season's board refreshes on the server every minute, so an
    // open page follows it (only while the tab is visible). Past seasons'
    // standings are final.
    staleTime: isCurrentSeason ? 60_000 : 30 * 60_000,
    refetchInterval: (query) =>
      isCurrentSeason ? nextRankRefetchMs(query.state.data?.updatedAt) : false,
    retry: false,
  });
  return {
    data: clientReady ? rankQuery.data : undefined,
    isPending: !clientReady || rankQuery.isPending,
  };
}

function GridRankBadge(props: GridRankProps) {
  const { data, isPending } = useGridRank(props);

  if (isPending) {
    return <ObjektScanStatus compact label="Updating rank…" />;
  }
  if (!data || data.rank === null || data.count === 0) return null;

  const rankText = `#${data.rank}`;

  return (
    <span className="text-base text-muted-foreground">
      {data.rank <= 10 ? (
        <span
          className={`relative mr-1 inline-block overflow-hidden rounded bg-black/70 px-1.5 py-0.5 align-middle font-mono text-base font-semibold leading-none text-white${rankTierClass(data.rank)}`}
        >
          {rankText}
        </span>
      ) : (
        <span className="mr-1">{rankText}</span>
      )}
      of {data.totalCrafters} crafters this season · top{" "}
      <span className="font-bold text-white">{data.percentile}%</span>
    </span>
  );
}

/**
 * The tooltip's picture: #1, #2, #3 and #10 as rungs on a line with their
 * grid counts, the crafters just above and below you (dimmer — they're not
 * reward places), and you slotted in where your count sits. Rungs are evenly
 * spaced, not to scale — #1 is often far ahead, which would crush the rest.
 */
function RankLadder({
  rungs,
  myCount,
  nickname,
}: {
  rungs: LadderRung[];
  myCount: number;
  /** The Cosmo nickname whose rank this is — the viewer's own, or a profile they're looking at. */
  nickname: string;
}) {
  const rows = buildRankLadder(rungs, myCount);
  // "1 to go" only ever sits on one row; its column exists only when it does.
  const hasToGo = rows.some((r) => r.kind === "you" && r.toNext !== null);

  // A table in all but name: every row shares the list's columns (subgrid) —
  // place, count (right-aligned so digits line up), "grid(s)", and "to go" —
  // so the counts stack neatly whatever their width.
  return (
    <ol
      className={cn(
        "relative mt-1 grid gap-y-2 pl-5 tabular-nums",
        hasToGo
          ? "grid-cols-[minmax(0,1fr)_auto_auto_auto]"
          : "grid-cols-[minmax(0,1fr)_auto_auto]",
      )}
    >
      {/* The rail the rungs sit on. */}
      <span
        aria-hidden
        className="absolute top-1.5 bottom-1.5 left-[5px] w-px bg-muted-foreground/40"
      />
      {rows.map((row) => {
        const isYou = row.kind === "you" || row.you;
        const isNeighbour = row.kind === "rung" && !row.milestone && !row.you;
        return (
          <li
            key={row.kind === "you" ? "you" : row.rank}
            className={cn(
              "relative col-span-full grid grid-cols-subgrid items-baseline",
              isYou
                ? "font-medium text-foreground"
                : isNeighbour
                  ? "text-muted-foreground/70"
                  : "text-muted-foreground",
            )}
          >
            <span
              aria-hidden
              className={cn(
                "absolute top-1/2 -translate-y-1/2 rounded-full border-2 border-popover",
                isNeighbour
                  ? "-left-[18px] h-[7px] w-[7px] bg-muted-foreground/60"
                  : "-left-5 h-[11px] w-[11px]",
                !isNeighbour &&
                  (isYou ? "bg-foreground" : "bg-muted-foreground"),
              )}
            />
            <span className="min-w-0 truncate pr-3">
              {row.kind === "you"
                ? nickname
                : `#${row.rank}${row.you ? ` · ${nickname}` : ""}`}
            </span>
            <span className="text-right">{row.count}</span>
            <span className="pl-1">{row.count === 1 ? "grid" : "grids"}</span>
            {hasToGo && (
              <span className="pl-2 font-normal whitespace-nowrap text-muted-foreground">
                {row.kind === "you" && row.toNext !== null
                  ? `${row.toNext} to go`
                  : ""}
              </span>
            )}
          </li>
        );
      })}
    </ol>
  );
}

/** Re-renders every 30s so "updated 4 min ago" keeps counting up. */
function useNow(intervalMs = 30_000) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), intervalMs);
    return () => clearInterval(id);
  }, [intervalMs]);
  return now;
}

/**
 * The line under the header for the season still being ranked: the grids
 * needed for the next of #10, #3 and #1 (#20 sees "to #10", #5 "to #3", #3
 * "to #1"), and how fresh the counts are — near the end of a season people
 * check whether their spot is safe, so the age is shown rather than hidden.
 */
function GridRankMilestones(props: GridRankProps) {
  const { data } = useGridRank(props);
  const now = useNow();
  if (!data || data.rank === null || data.count === 0) return null;

  const next = data.gridsTo?.[0];
  // Responses cached from before updatedAt existed just skip the age.
  const age =
    data.updatedAt === undefined ? null : formatAge(data.updatedAt, now);
  if (!next && !age) return null;

  const parts = [
    next && formatNextMilestone(next),
    age && (next ? `updated ${age}` : `Updated ${age}`),
  ].filter(Boolean);

  return (
    <p className="flex items-center gap-1 text-sm text-muted-foreground tabular-nums">
      {parts.join(" · ")}
      <TooltipProvider>
        <Tooltip>
          <TooltipTrigger
            type="button"
            aria-label="How this is worked out"
            className="rounded-full outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            <InfoIcon className="h-4 w-4 shrink-0" />
          </TooltipTrigger>
          <TooltipContent className="w-60 text-xs">
            {data.ladder && data.ladder.length > 0 && (
              <RankLadder
                rungs={data.ladder}
                myCount={data.count}
                nickname={props.nickname}
              />
            )}
            <p className="mt-3 text-muted-foreground">
              Refreshes every minute while the season is still being ranked.
            </p>
          </TooltipContent>
        </Tooltip>
      </TooltipProvider>
    </p>
  );
}

function GridShareButton({
  nickname,
  member,
  season,
}: {
  nickname: string;
  member: string;
  season: string;
}) {
  const [generatingImage, setGeneratingImage] = useState(false);

  // Discord (and most link-unfurlers) cache a URL's embed for a while after
  // the first fetch, and cache the referenced og:image separately from the
  // page metadata — so re-sharing the same clean URL later can still show a
  // stale rank/image. Appending a one-off token to both the page URL and the
  // og:image URL makes each "Share link" click look unseen to both caches,
  // forcing a fresh fetch. The token is stripped from the address bar right
  // after landing (see member-dex-content.tsx) — it has no purpose beyond
  // that first fetch.
  const handleShareLink = async () => {
    const token = Math.random().toString(36).slice(2, 8);
    const params = new URLSearchParams({
      view: "grid",
      season,
      share: token,
    });
    const url = sectionAbsoluteUrl(
      `/collection/${encodeURIComponent(nickname)}/${encodeURIComponent(member)}?${params}`,
    );
    try {
      await navigator.clipboard.writeText(url);
      toast.success("Link copied");
    } catch {
      toast.error("Couldn't copy link");
    }
  };

  // Reuses the same PNG the og:image tag serves rather than re-rendering the
  // board client-side — one less code path to keep visually in sync with
  // grid-board.tsx.
  const handleGenerateImage = async () => {
    setGeneratingImage(true);
    try {
      const res = await fetch(
        `/collection/${encodeURIComponent(nickname)}/${encodeURIComponent(member)}/og/grid?season=${encodeURIComponent(season)}`,
        { cache: "no-store" },
      );
      if (!res.ok) throw new Error("Failed to generate image");
      const blob = await res.blob();
      const outcome = await shareOrDownloadBlob(
        blob,
        `${member}-${season}-grid-${Date.now()}.png`,
      );
      if (outcome === "shared") toast.success("Image shared!");
      else if (outcome === "downloaded") toast.success("Image downloaded!");
    } catch {
      toast.error("Couldn't generate image");
    } finally {
      setGeneratingImage(false);
    }
  };

  return (
    <ShareButton
      onShareLink={handleShareLink}
      onGenerateImage={handleGenerateImage}
      generatingImage={generatingImage}
    />
  );
}

export function GridSection({
  member,
  season,
  isCurrentSeason,
  collections,
  address,
  nickname,
  viewConsumed,
  ownershipLoaded,
  tradabilityLoaded,
}: Props) {
  const byEdition = useMemo(() => {
    const map = new Map<
      Edition,
      { firsts: ProgressCollection[]; specials: ProgressCollection[] }
    >();
    for (const c of collections) {
      const edition = getCollectionEdition({
        artist: c.artist,
        class: c.class,
        onOffline: c.onOffline,
        collectionNo: c.collectionNo,
        season: c.season,
      });
      if (!edition) continue;
      const entry = map.get(edition) ?? { firsts: [], specials: [] };
      if (c.class === "First") entry.firsts.push(c);
      else if (c.class === "Special") entry.specials.push(c);
      map.set(edition, entry);
    }
    for (const entry of map.values()) {
      entry.firsts.sort((a, b) =>
        a.collectionNo.localeCompare(b.collectionNo, undefined, {
          numeric: true,
        }),
      );
      // Originals ahead of reprints, so the board opens on the usual reward.
      entry.specials.sort(
        (a, b) =>
          Number(isReprint(a)) - Number(isReprint(b)) ||
          a.collectionNo.localeCompare(b.collectionNo, undefined, {
            numeric: true,
          }),
      );
    }
    return map;
  }, [collections]);

  const editionsWithData = EDITIONS.filter(
    (e) => (byEdition.get(e)?.firsts.length ?? 0) > 0,
  );

  if (editionsWithData.length === 0) return null;

  const rankProps = { address, nickname, member, season, isCurrentSeason };

  return (
    <div className="space-y-4">
      <div className="space-y-1">
        <div className="flex items-baseline justify-between gap-3">
          <div className="flex items-baseline gap-3">
            <h3 className="font-semibold text-xl">{season}</h3>
            <GridRankBadge {...rankProps} />
          </div>
          <GridShareButton
            nickname={nickname}
            member={member}
            season={season}
          />
        </div>
        {isCurrentSeason && <GridRankMilestones {...rankProps} />}
      </div>
      <div className="flex flex-wrap items-stretch gap-8">
        {editionsWithData.map((edition, i) => {
          const entry = byEdition.get(edition);
          if (!entry) return null;
          return (
            <Fragment key={edition}>
              {i > 0 && (
                <div className="hidden w-px shrink-0 self-stretch bg-border sm:block" />
              )}
              <GridBoard
                edition={edition}
                firsts={entry.firsts}
                specials={entry.specials}
                address={address}
                nickname={nickname}
                seasonCollections={collections}
                viewConsumed={viewConsumed}
                ownershipLoaded={ownershipLoaded}
                tradabilityLoaded={tradabilityLoaded}
              />
            </Fragment>
          );
        })}
      </div>
    </div>
  );
}
