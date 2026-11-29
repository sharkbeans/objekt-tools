import assert from "node:assert/strict";
import test from "node:test";
import { buildRankLadder, ladderRungsOf } from "./grid-rank-ladder";

// Kotone-like board: #1 20, #2 15, #3 13, …, #10 5, then a long tail.
const board = [20, 15, 13, 11, 9, 8, 7, 6, 6, 5, 4, 4, 3, 3, 3, 2, 2, 1, 1];

const rung = (rank: number, count: number, milestone = true) => ({
  rank,
  count,
  milestone,
});

test("rungs are #1–3 and #10 plus your nearest neighbours", () => {
  // 2 grids: just above is 3 (#13), just below is 1 (#18).
  assert.deepEqual(ladderRungsOf(board, 2), [
    rung(1, 20),
    rung(2, 15),
    rung(3, 13),
    rung(10, 5),
    rung(13, 3, false),
    rung(18, 1, false),
  ]);
});

test("a neighbour with a milestone's count isn't repeated", () => {
  // 4 grids: just above is 5, which #10 already shows; below is 3 (#13).
  assert.deepEqual(ladderRungsOf(board, 4), [
    rung(1, 20),
    rung(2, 15),
    rung(3, 13),
    rung(10, 5),
    rung(13, 3, false),
  ]);
});

test("at the top there is no one above, and short boards have fewer places", () => {
  assert.deepEqual(ladderRungsOf([6, 2], 6), [rung(1, 6), rung(2, 2)]);
});

test("you sit under the row you're chasing, with the gap to it", () => {
  const rows = buildRankLadder(ladderRungsOf(board, 2), 2);
  assert.deepEqual(
    rows.map((r) => (r.kind === "you" ? "you" : r.rank)),
    [1, 2, 3, 10, 13, "you", 18],
  );
  assert.deepEqual(rows[5], { kind: "you", count: 2, toNext: 1 });
});

test("matching a rung's count puts you on that rung", () => {
  const rows = buildRankLadder(ladderRungsOf(board, 13), 13);
  assert.deepEqual(rows[2], { kind: "rung", ...rung(3, 13), you: true });
  assert.equal(
    rows.some((r) => r.kind === "you"),
    false,
  );
});

test("at #1 you're on the top rung", () => {
  const rows = buildRankLadder(ladderRungsOf(board, 20), 20);
  assert.deepEqual(rows[0], { kind: "rung", ...rung(1, 20), you: true });
});
