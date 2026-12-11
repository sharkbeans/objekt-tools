import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { COSMO_SPIN_ADDRESS } from "@/lib/indexer-constants";
import { type Ask, diffAsks, settleAsks } from "@/lib/market-asks";

const ask = (tokenId: string, over: Partial<Ask> = {}): Ask => ({
  tokenId,
  slug: "binary02-joobin-317z",
  seller: "0xann",
  price: 5,
  currency: "USD",
  ...over,
});
const open = (id: number, tokenId: string, over: Partial<Ask> = {}) => ({
  id,
  ...ask(tokenId, over),
});
const NONE = new Set<string>();

describe("what changed between scans", () => {
  it("is nothing when asks stay up", () => {
    assert.deepEqual(diffAsks([open(1, "a")], [ask("a")], NONE), {
      opened: [],
      repriced: [],
      ended: [],
    });
  });

  it("starts a new row on a new copy, price or currency", () => {
    const { opened, repriced } = diffAsks(
      [open(1, "a"), open(2, "b")],
      [ask("a", { price: 4 }), ask("b", { currency: "KRW" }), ask("c")],
      NONE,
    );
    assert.deepEqual(
      opened.map((o) => o.tokenId),
      ["a", "b", "c"],
    );
    assert.deepEqual(repriced, [1, 2]);
  });

  it("ends an ask that's gone, even if the buyer now lists it", () => {
    const diff = diffAsks(
      [open(1, "a")],
      [ask("a", { seller: "0xbob" })],
      NONE,
    );
    assert.deepEqual(diff.ended, [1]);
    assert.equal(diff.opened[0].seller, "0xbob");
  });

  it("doesn't end one whose seller's list couldn't be read", () => {
    const diff = diffAsks([open(1, "a")], [], new Set(["0xann"]));
    assert.deepEqual(diff.ended, []);
  });
});

describe("what became of an ask", () => {
  const ended = {
    id: 1,
    tokenId: "a",
    seller: "0xann",
    seenAt: new Date("2026-12-10T00:00:00Z"),
    endedAt: new Date("2026-12-11T00:00:00Z"),
  };
  const sent = (timestamp: string, to = "0xBob", id = "a", from = "0xAnn") => ({
    transfer: { from, to, timestamp },
    objekt: { id },
  });
  const soon = new Date("2026-12-11T00:05:00Z");
  const later = new Date("2026-12-14T00:05:00Z");

  it("is sent when the copy went to someone", () => {
    assert.deepEqual(
      settleAsks([ended], [sent("2026-12-10T12:00:00Z")], soon),
      [
        {
          id: 1,
          outcome: "sent",
          sentTo: "0xbob",
          sentAt: new Date("2026-12-10T12:00:00Z"),
        },
      ],
    );
  });

  it("waits a few days for a copy taken down before it's sent", () => {
    assert.deepEqual(settleAsks([ended], [], soon), []);
    const late = [sent("2026-12-12T09:00:00Z")];
    assert.equal(settleAsks([ended], late, later)[0].outcome, "sent");
    assert.equal(settleAsks([ended], [], later)[0].outcome, "removed");
  });

  it("isn't a sale when it was spun, or sent before it was listed", () => {
    const spun = [sent("2026-12-10T12:00:00Z", COSMO_SPIN_ADDRESS)];
    assert.equal(settleAsks([ended], spun, soon)[0].outcome, "spun");
    const before = [sent("2026-12-09T12:00:00Z")];
    assert.deepEqual(settleAsks([ended], before, soon), []);
  });

  it("goes by the seller's own transfers of that copy", () => {
    const others = [
      sent("2026-12-10T12:00:00Z", "0xBob", "b"),
      sent("2026-12-10T12:00:00Z", "0xCat", "a", "0xBob"),
    ];
    assert.deepEqual(settleAsks([ended], others, soon), []);
  });
});
