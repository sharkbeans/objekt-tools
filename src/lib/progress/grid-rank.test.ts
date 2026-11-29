import assert from "node:assert/strict";
import test from "node:test";
import { gridsToMilestones } from "./grid-rank";

// Every crafter's count, highest first: #1 40, #2–4 tied at 30, then down.
const counts = [40, 30, 30, 30, 20, 18, 15, 12, 10, 9, 7, 5, 2, 1];

test("lists every milestone above the crafter, nearest first", () => {
  // 5 grids is #12. The 10th place holds 9, the 3rd holds 30, the 1st 40.
  assert.deepEqual(gridsToMilestones(counts, 5), [
    { rank: 10, needed: 4 },
    { rank: 3, needed: 25 },
    { rank: 1, needed: 35 },
  ]);
});

test("matching a tied count is enough to share its rank", () => {
  // 30 grids ties #2–4, so #3 is already reached; only #1 remains.
  assert.deepEqual(gridsToMilestones(counts, 30), [{ rank: 1, needed: 10 }]);
});

test("a crafter tied at the 10th count has reached #10", () => {
  assert.deepEqual(gridsToMilestones(counts, 9), [
    { rank: 3, needed: 21 },
    { rank: 1, needed: 31 },
  ]);
});

test("nothing is left at #1, tied or alone", () => {
  assert.deepEqual(gridsToMilestones(counts, 40), []);
  assert.deepEqual(gridsToMilestones([40, 40, 3], 40), []);
});

test("with fewer crafters than a milestone, one grid reaches it", () => {
  // Only two crafters: a non-crafter needs 1 grid for the top 10 and top 3.
  assert.deepEqual(gridsToMilestones([6, 2], 0), [
    { rank: 10, needed: 1 },
    { rank: 3, needed: 1 },
    { rank: 1, needed: 6 },
  ]);
  assert.deepEqual(gridsToMilestones([6, 2], 2), [{ rank: 1, needed: 4 }]);
});

test("nobody has crafted yet", () => {
  assert.deepEqual(gridsToMilestones([], 0), [
    { rank: 10, needed: 1 },
    { rank: 3, needed: 1 },
    { rank: 1, needed: 1 },
  ]);
});
