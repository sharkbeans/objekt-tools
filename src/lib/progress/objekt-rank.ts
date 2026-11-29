import {
  fetchArtistDetail,
  fetchRankSnapshots,
  fetchRankTop,
} from "@/lib/cosmo/client";
import type { ValidArtist } from "@/lib/cosmo/types";
import { getCachedStaleWhileRevalidate } from "@/lib/server-cache";

/**
 * The place on each member's Objekt board that pays out: for tripleS, the top
 * 100 buyers of a member get a next-season DCO.
 */
export const OBJEKT_RANK_REWARD_PLACE = 100;

// Cosmo recalculates its boards through the day (a board's `rangeTo` has been
// seen anywhere from half an hour to most of a day old), so re-read every 20
// minutes. Two Cosmo calls per refresh, only for members someone is viewing.
const BOARD_TTL_MS = 20 * 60_000;
const MEMBER_IDS_TTL_MS = 6 * 60 * 60_000;
// Boards run to a few thousand people at most; a ceiling keeps one bad
// `maxRank` from asking Cosmo for something huge.
const MAX_BOARD_SIZE = 5000;

type BoardEntry = { nickname: string; count: number };

type Board = {
  season: string;
  /** How current Cosmo's figures are (epoch ms), or null if it didn't say. */
  countedUntil: number | null;
  /** Highest count first. */
  entries: BoardEntry[];
};

export type ObjektRank = {
  /** The season Cosmo is ranking — always the current one. */
  season: string;
  /** Objekts bought this season (Cosmo's count; gifts don't count). */
  count: number;
  rank: number | null;
  totalBuyers: number;
  /** More objekts to reach the reward place; null once inside it. */
  toRewardPlace: number | null;
  /** How current Cosmo's figures are (epoch ms), or null if it didn't say. */
  countedUntil: number | null;
};

/**
 * Where `nickname` stands on a board, highest count first. Ties share a rank,
 * as in the grid ranking (Cosmo's own list numbers ties one after another, but
 * counts tied crafters as inside a reward tier).
 */
export function standingOnBoard(
  entries: readonly BoardEntry[],
  nickname: string,
): Pick<ObjektRank, "count" | "rank" | "totalBuyers" | "toRewardPlace"> {
  const wanted = nickname.toLowerCase();
  const mine = entries.find((e) => e.nickname.toLowerCase() === wanted);
  const count = mine?.count ?? 0;
  const atRewardPlace = entries[OBJEKT_RANK_REWARD_PLACE - 1]?.count ?? 1;
  const needed = atRewardPlace - count;
  return {
    count,
    rank: mine ? 1 + entries.filter((e) => e.count > count).length : null,
    totalBuyers: entries.length,
    toRewardPlace: needed > 0 ? needed : null,
  };
}

async function getCosmoMemberId(
  artist: ValidArtist,
  member: string,
): Promise<number | null> {
  const ids = await getCachedStaleWhileRevalidate(
    `cosmo-member-ids:v1:${artist}`,
    MEMBER_IDS_TTL_MS,
    async () => {
      const detail = await fetchArtistDetail(artist);
      if (!detail?.artistMembers) throw new Error("Cosmo artist unavailable");
      return Object.fromEntries(
        detail.artistMembers.map((m) => [m.name.toLowerCase(), m.id]),
      );
    },
  );
  return ids[member.toLowerCase()] ?? null;
}

async function getObjektBoard(
  artist: ValidArtist,
  memberId: number,
): Promise<Board | null> {
  return getCachedStaleWhileRevalidate(
    `cosmo-objekt-board:v2:${artist}:${memberId}`,
    BOARD_TTL_MS,
    async () => {
      const snapshots = await fetchRankSnapshots(artist, memberId);
      const snapshot = snapshots.find(
        (s) => s?.kind === "hold_objekts_per_season",
      );
      if (!snapshot) return null;
      const size = Math.min(Math.max(snapshot.maxRank, 10), MAX_BOARD_SIZE);
      const top = await fetchRankTop(
        artist,
        memberId,
        "hold_objekts_per_season",
        size,
      );
      // Live boards carry `rangeTo` but no `activeAt`; stored snapshots both.
      const asOf = Date.parse(
        snapshot.rangeTo ?? snapshot.activeAt ?? snapshot.createdAt ?? "",
      );
      return {
        season: top.season,
        countedUntil: Number.isFinite(asOf) ? asOf : null,
        entries: top.rankItems
          .map((item) => ({
            nickname: item.user.nickname,
            count: item.rankData,
          }))
          .sort((a, b) => b.count - a.count),
      };
    },
  );
}

/**
 * Where `nickname` ranks among this season's buyers of `member`'s objekts, from
 * Cosmo's own Objekt ranking. Cosmo counts objekts *bought* in the season, not
 * gifted ones — something the on-chain transfer log can't tell apart, which is
 * why this reads Cosmo instead of the indexer. Null when the member has no
 * board (no Cosmo id, or the board isn't live).
 */
export async function getObjektPurchaseRank(
  nickname: string,
  artist: ValidArtist,
  member: string,
): Promise<ObjektRank | null> {
  const memberId = await getCosmoMemberId(artist, member);
  if (memberId === null) return null;
  const board = await getObjektBoard(artist, memberId);
  if (!board) return null;
  return {
    season: board.season,
    countedUntil: board.countedUntil,
    ...standingOnBoard(board.entries, nickname),
  };
}
