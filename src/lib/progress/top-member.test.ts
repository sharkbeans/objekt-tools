import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { topMember } from "@/lib/progress/top-member";
import type { ProgressRollup } from "@/lib/progress/types";

const row = (
  member: string,
  owned: number,
  total: number,
  artist = "tripleS",
): ProgressRollup => ({
  artist,
  member,
  class: "First",
  season: "Atom01",
  onOffline: "online",
  owned,
  total,
});

describe("topMember", () => {
  it("adds up a member's rows and picks the biggest share", () => {
    assert.deepEqual(
      topMember([
        row("SeoYeon", 8, 10),
        row("SeoYeon", 0, 30),
        row("SoHyun", 150, 205),
        row("SoHyun", 150, 205),
      ]),
      { artist: "tripleS", member: "SoHyun", owned: 300, total: 410 },
    );
  });

  it("breaks a tie by how many are owned", () => {
    assert.equal(
      topMember([row("SeoYeon", 5, 10), row("SoHyun", 50, 100)])?.member,
      "SoHyun",
    );
  });

  it("ignores entries that aren't members", () => {
    assert.equal(topMember([row("Not A Member", 5, 5)]), null);
  });

  it("is null when nothing is collected", () => {
    assert.equal(topMember([row("SeoYeon", 0, 10)]), null);
    assert.equal(topMember([]), null);
  });
});
