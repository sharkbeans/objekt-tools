import { realMembersByArtist, type ValidArtist } from "@/lib/filters";
import type { ProgressRollup } from "@/lib/progress/types";

export type TopMember = {
  artist: string;
  member: string;
  owned: number;
  total: number;
};

/**
 * The member furthest along, as the Grids tab sorts them: by share collected,
 * then by how many. Null when nothing is collected.
 */
export function topMember(
  rollups: readonly ProgressRollup[],
): TopMember | null {
  const members = new Map<string, TopMember>();
  for (const { artist, member, owned, total } of rollups) {
    if (!realMembersByArtist[artist as ValidArtist]?.includes(member)) continue;
    const key = `${artist}|${member}`;
    const row = members.get(key) ?? { artist, member, owned: 0, total: 0 };
    row.owned += owned;
    row.total += total;
    members.set(key, row);
  }
  let top: TopMember | null = null;
  for (const row of members.values()) {
    if (row.owned === 0 || row.total === 0) continue;
    const ahead = top
      ? row.owned / row.total - top.owned / top.total || row.owned - top.owned
      : 1;
    if (ahead > 0) top = row;
  }
  return top;
}
