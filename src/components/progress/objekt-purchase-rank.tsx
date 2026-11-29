"use client";

import { useQuery } from "@tanstack/react-query";
import { InfoIcon } from "lucide-react";
import { useEffect, useState } from "react";
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import { formatAge } from "@/lib/match/captures";

interface ObjektRankResponse {
  artist: string;
  season: string;
  count: number;
  rank: number | null;
  totalBuyers: number;
  toRewardPlace: number | null;
  countedUntil: number | null;
}

/**
 * "#84 of 749 in Divine02 purchases · 16 more to top 100": where this collector
 * ranks on Cosmo's own Objekt board for the member this season. Only tripleS
 * is known to reward a place on it (top 100 → next-season DCO), so the top-100
 * part shows for tripleS alone. Renders nothing when they aren't on the board
 * or Cosmo can't be reached.
 */
export function ObjektPurchaseRank({
  nickname,
  member,
}: {
  nickname: string;
  member: string;
}) {
  const [clientReady, setClientReady] = useState(false);
  useEffect(() => setClientReady(true), []);

  const query = useQuery<ObjektRankResponse>({
    queryKey: ["objekt-rank", nickname.toLowerCase(), member],
    queryFn: async () => {
      const res = await fetch(
        `/api/progress/${encodeURIComponent(nickname)}/${encodeURIComponent(member)}/objekt-rank`,
      );
      if (!res.ok) throw new Error("Failed to load objekt rank");
      return res.json();
    },
    // The server re-reads Cosmo's board every 20 minutes.
    staleTime: 10 * 60_000,
    retry: false,
  });
  const data = clientReady ? query.data : undefined;
  if (!data || data.rank === null) return null;

  const rewarded = data.artist === "tripleS";
  const toTop100 =
    rewarded && data.toRewardPlace !== null
      ? ` · ${data.toRewardPlace} more to top 100`
      : rewarded
        ? " · top 100"
        : "";

  return (
    <p className="flex items-center gap-1 text-sm text-muted-foreground tabular-nums">
      <span>
        #{data.rank} of {data.totalBuyers} in {data.season} purchases{toTop100}
      </span>
      <TooltipProvider>
        <Tooltip>
          <TooltipTrigger
            type="button"
            aria-label="About the buyer ranking"
            className="rounded-full outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            <InfoIcon className="h-4 w-4 shrink-0" />
          </TooltipTrigger>
          <TooltipContent className="w-60 text-xs">
            <p>
              Cosmo's own Objekt ranking: {member} objekts bought this season.
              Gifted objekts don't count.
              {rewarded && " The top 100 get a DCO next season."}
            </p>
            {data.countedUntil !== null && (
              <p className="mt-1.5 text-muted-foreground">
                Cosmo's figures as of {formatAge(data.countedUntil, Date.now())}
                .
              </p>
            )}
          </TooltipContent>
        </Tooltip>
      </TooltipProvider>
    </p>
  );
}
