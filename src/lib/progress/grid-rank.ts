import { primaryIndexerPool } from "@/lib/db/indexer";
import { ZERO_ADDRESS } from "@/lib/indexer-constants";
import { isIndexerBypassed } from "@/lib/indexer-fallback";
import {
  type LadderRung,
  ladderRungsOf,
} from "@/lib/progress/grid-rank-ladder";
import { getCachedStaleWhileRevalidate } from "@/lib/server-cache";

/**
 * The places Cosmo's season ranking rewards: #1–3 get the gold, silver and
 * bronze badges, and the top 10 gets a badge (plus a next-season PCO for
 * tripleS and ARTMS). Nearest first, which is the order they're shown in.
 */
export const GRID_RANK_MILESTONES = [10, 3, 1] as const;

export type GridRankMilestone = {
  rank: number;
  /** More grids needed to reach `rank`, always at least 1. */
  needed: number;
};

export type GridRank = {
  count: number;
  rank: number | null;
  totalCrafters: number;
  percentile: number | null;
  /** Milestones not reached yet, nearest first. Empty at #1. */
  gridsTo: GridRankMilestone[];
  /** #1, #2, #3, #10 and your nearest neighbours, for the tooltip's ladder. */
  ladder: LadderRung[];
  /**
   * When these counts were read from the indexer (epoch ms). Served from a
   * shared cache, so up to a minute old for the current season — older while
   * a refresh is in flight or the indexer is failing and the last good list
   * is being served.
   */
  updatedAt: number;
};

/**
 * How long a board's counts are reused. The season still being ranked
 * refreshes every minute — people near the cutoff watch their spot, and one
 * grouped query per board per minute is light (~0.1s each). Finished seasons'
 * standings don't move, so they're read a few times a day.
 */
export const CURRENT_SEASON_TTL_MS = 60_000;
const PAST_SEASON_TTL_MS = 6 * 60 * 60_000;

type CraftCountRow = {
  address: string;
  n: string;
};

/**
 * How many more grids `count` needs to reach each milestone rank it hasn't
 * reached yet. `sortedCounts` is every crafter's count, highest first.
 *
 * Ties share a rank, so a count is #K or better exactly when it is at least
 * the count held in the Kth position — matching it is enough, beating it
 * isn't required. With fewer than K crafters, any grid at all is #K or better.
 */
export function gridsToMilestones(
  sortedCounts: readonly number[],
  count: number,
): GridRankMilestone[] {
  return GRID_RANK_MILESTONES.flatMap((rank) => {
    const needed = (sortedCounts[rank - 1] ?? 1) - count;
    return needed > 0 ? [{ rank, needed }] : [];
  });
}

/**
 * Where a single address's grid-craft count for a member/season ranks among
 * everyone who's crafted at least one grid. Shared by the grid-rank API
 * route (live UI badge) and the grid OG image, so both read the same cached
 * counts instead of duplicating the query.
 *
 * `isCurrentSeason` picks the refresh rate. The cache is stale-while-
 * revalidate: once a board is due, the next caller gets the previous list at
 * once and a single background query replaces it, so nobody waits on the
 * indexer and a crowd of visitors still costs one query per board.
 */
export async function getGridRank(
  address: string,
  member: string,
  season: string,
  { isCurrentSeason }: { isCurrentSeason: boolean },
): Promise<GridRank> {
  const { counts, loadedAt } = await getCachedStaleWhileRevalidate(
    `grid-rank:v3:${member.toLowerCase()}:${season.toLowerCase()}`,
    isCurrentSeason ? CURRENT_SEASON_TTL_MS : PAST_SEASON_TTL_MS,
    async () => {
      // No API equivalent ranks every crafter; while the indexer is known to
      // be down, fail at once instead of waiting on a connection timeout.
      // Never from the secondary indexer, which has no pre-migration grids
      // under Base wallets (see primaryIndexerPool): a failed refresh keeps
      // serving the previous board instead.
      if (isIndexerBypassed()) throw new Error("Indexer unavailable");
      const res = await primaryIndexerPool.query<CraftCountRow>(
        `
          select reward."to" as address, count(*)::text as n
          from transfer reward
          join collection c on c.id = reward.collection_id
          where reward."from" = $1
            and c.member = $2
            and c.class = 'Special'
            and c.on_offline = 'online'
            and c.season = $3
          group by address
          order by n desc
        `,
        [ZERO_ADDRESS, member, season],
      );
      // `n` is text, so the query's own order is alphabetical ("9" before
      // "10"). The milestones read counts by position, so sort numerically.
      const counts = res.rows
        .map((row) => ({
          address: row.address.toLowerCase(),
          count: Number(row.n),
        }))
        .sort((a, b) => b.count - a.count);
      return { counts, loadedAt: Date.now() };
    },
  );

  const normalizedAddress = address.toLowerCase();
  const totalCrafters = counts.length;
  const mine = counts.find((c) => c.address === normalizedAddress);
  const sortedCounts = counts.map((c) => c.count);
  const gridsTo = gridsToMilestones(sortedCounts, mine?.count ?? 0);
  const ladder = ladderRungsOf(sortedCounts, mine?.count ?? 0);

  if (!mine) {
    return {
      count: 0,
      rank: null,
      totalCrafters,
      percentile: null,
      gridsTo,
      ladder,
      updatedAt: loadedAt,
    };
  }

  // Rank ties share the same position — everyone tied at N gets the same
  // rank, no arbitrary tiebreak by address/timestamp.
  const rank = 1 + counts.filter((c) => c.count > mine.count).length;

  return {
    count: mine.count,
    rank,
    totalCrafters,
    percentile: Math.round((rank / totalCrafters) * 1000) / 10,
    gridsTo,
    ladder,
    updatedAt: loadedAt,
  };
}
