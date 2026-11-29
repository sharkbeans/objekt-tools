/**
 * One rung of the grid-rank tooltip's ladder: a place on the board and the
 * grid count held there. `milestone` rungs are the places Cosmo rewards
 * (#1–3 badges, top 10); the others are the crafters just above and below you.
 */
export type LadderRung = { rank: number; count: number; milestone: boolean };

/** The places shown on the ladder whenever the board reaches them. */
export const LADDER_PLACES = [1, 2, 3, 10] as const;

export type LadderRow =
  | ({ kind: "rung"; you: boolean } & LadderRung)
  | { kind: "you"; count: number; toNext: number | null };

/**
 * The rungs for one viewer, from every crafter's count (highest first):
 * #1, #2, #3 and #10, plus the nearest crafter above and below `myCount`.
 * A neighbour holding the same count as a milestone rung is left out, since
 * that row would say the same thing twice.
 */
export function ladderRungsOf(
  sortedCounts: readonly number[],
  myCount: number,
): LadderRung[] {
  const rankOf = (count: number) =>
    1 + sortedCounts.filter((c) => c > count).length;

  const rungs: LadderRung[] = LADDER_PLACES.flatMap((rank) => {
    const count = sortedCounts[rank - 1];
    return count === undefined ? [] : [{ rank, count, milestone: true }];
  });

  // The closest count above yours, and the closest below.
  const above = sortedCounts.findLast((c) => c > myCount);
  const below = sortedCounts.find((c) => c < myCount);
  for (const count of [above, below]) {
    if (count === undefined) continue;
    if (rungs.some((r) => r.count === count)) continue;
    rungs.push({ rank: rankOf(count), count, milestone: false });
  }

  return rungs.sort((a, b) => b.count - a.count || a.rank - b.rank);
}

/**
 * The ladder's rows top to bottom, with the viewer slotted in by count. Ties
 * share a rank, so a viewer whose count matches a rung *is* on that rung —
 * that row is marked instead of adding a separate "You" row. `toNext` is how
 * many more grids reach the row just above (null at the top).
 */
export function buildRankLadder(
  rungs: readonly LadderRung[],
  myCount: number,
): LadderRow[] {
  const sorted = [...rungs].sort(
    (a, b) => b.count - a.count || a.rank - b.rank,
  );
  const rows: LadderRow[] = [];
  let placed = false;

  for (const rung of sorted) {
    if (!placed && rung.count === myCount) {
      rows.push({ kind: "rung", ...rung, you: true });
      placed = true;
      continue;
    }
    if (!placed && rung.count < myCount) {
      rows.push(youRow(rows, myCount));
      placed = true;
    }
    rows.push({ kind: "rung", ...rung, you: false });
  }
  if (!placed) rows.push(youRow(rows, myCount));
  return rows;
}

function youRow(above: LadderRow[], myCount: number): LadderRow {
  const next = above.at(-1);
  return {
    kind: "you",
    count: myCount,
    toNext: next ? next.count - myCount : null,
  };
}
