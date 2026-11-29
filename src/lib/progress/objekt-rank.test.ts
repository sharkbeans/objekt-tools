import assert from "node:assert/strict";
import test from "node:test";
import { standingOnBoard } from "./objekt-rank";

// 120 buyers: counts 240 down to 2 in steps of 2, with #100 holding 42.
const board = Array.from({ length: 120 }, (_, i) => ({
  nickname: `buyer${i + 1}`,
  count: 240 - i * 2,
}));

test("outside the top 100: rank, and how many more reach #100", () => {
  // buyer110 has 22; #100 holds 42.
  assert.deepEqual(standingOnBoard(board, "buyer110"), {
    count: 22,
    rank: 110,
    totalBuyers: 120,
    toRewardPlace: 20,
  });
});

test("inside the top 100 there is nothing left to reach", () => {
  assert.equal(standingOnBoard(board, "buyer100").toRewardPlace, null);
  assert.equal(standingOnBoard(board, "buyer7").rank, 7);
});

test("nicknames match regardless of case", () => {
  assert.equal(standingOnBoard(board, "BUYER5").rank, 5);
});

test("ties share a rank", () => {
  const tied = [
    { nickname: "a", count: 9 },
    { nickname: "b", count: 5 },
    { nickname: "c", count: 5 },
    { nickname: "d", count: 1 },
  ];
  assert.equal(standingOnBoard(tied, "c").rank, 2);
  assert.equal(standingOnBoard(tied, "d").rank, 4);
});

test("not on the board: no rank; a short board needs just one objekt", () => {
  assert.deepEqual(standingOnBoard(board.slice(0, 3), "nobody"), {
    count: 0,
    rank: null,
    totalBuyers: 3,
    toRewardPlace: 1,
  });
});
