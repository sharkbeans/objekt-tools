import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { MarketEntry } from "@/lib/inventory-market-api";
import {
  parseSaleList,
  type SaleEntry,
  scanSellers,
} from "@/lib/market-sellers";

const HEADER = "collection_slug,collection_id,token_id,price,is_qyop,note\n";

describe("a sale list's export", () => {
  it("reads past quotes, commas and newlines in notes", () => {
    const entries = parseSaleList(
      "l",
      `${HEADER}a-1z,A 1Z,1,5,false,"two, for ""9""\nor swap"\r\nb-1z,B 1Z,2,,false,`,
    );
    assert.deepEqual(entries, [
      { slug: "a-1z", collectionId: "A 1Z", objekt: "1", price: 5 },
      { slug: "b-1z", collectionId: "B 1Z", objekt: "2", price: null },
    ]);
  });

  it("has no price when it's quote-your-own or zero", () => {
    const entries = parseSaleList(
      "l",
      `${HEADER}a,A,1,5,true,\na,A,2,0,false,\n`,
    );
    assert.deepEqual(
      entries.map((e) => e.price),
      [null, null],
    );
  });

  it("tells entries without a token apart", () => {
    const entries = parseSaleList(
      "l",
      `${HEADER}a,A,,5,false,\na,A,,6,false,\n`,
    );
    assert.equal(new Set(entries.map((e) => e.objekt)).size, 2);
  });

  it("refuses columns it doesn't know", () => {
    assert.throws(() => parseSaleList("l", "slug,cost\na,5\n"));
  });
});

/** A fake objekt.top: each list's seller and entries. */
function fake(
  lists: Record<
    string,
    { seller: string; entries: SaleEntry[]; hidden?: true }
  >,
) {
  const counts = new Map<string, Set<string>>();
  for (const { entries, hidden } of Object.values(lists)) {
    for (const { slug, objekt } of entries) {
      if (hidden) continue;
      counts.set(slug, (counts.get(slug) ?? new Set()).add(objekt));
    }
  }
  const market = [...counts].map(([slug, objekts]) => ({
    slug,
    count: objekts.size,
    minPrice: 1,
    hasQyop: false,
    listedAt: 0,
  })) as MarketEntry[];
  const read: string[] = [];
  return {
    market,
    read,
    readList: async (list: string) => {
      read.push(list);
      return lists[list]?.entries ?? null;
    },
    readListings: async (slug: string) =>
      Object.entries(lists)
        .filter(([, l]) => !l.hidden && l.entries.some((e) => e.slug === slug))
        .map(([list, l]) => ({ list, seller: l.seller, currency: "USD" })),
    isListed: async (list: string) => !lists[list]?.hidden,
  };
}
const entry = (
  slug: string,
  objekt: string,
  price: number | null = 5,
): SaleEntry => ({ slug, collectionId: slug, objekt, price });
const list = (seller: string) => ({ seller, currency: "USD" });

describe("a market scan", () => {
  it("finds every list from nothing and counts sellers, not listings", async () => {
    const top = fake({
      hoard: {
        seller: "ann",
        entries: [entry("a", "1"), entry("a", "2"), entry("b", "3")],
      },
      other: {
        seller: "bob",
        entries: [entry("b", "4"), entry("c", "5", null)],
      },
    });
    const scan = await scanSellers({ ...top, known: new Map() });
    assert.deepEqual(scan.sellers.get("a"), { sellers: 1, sole: "ann" });
    assert.deepEqual(scan.sellers.get("b"), { sellers: 2, sole: null });
    assert.deepEqual(scan.sellers.get("c"), { sellers: 0, sole: null });
    assert.deepEqual([...scan.lists.keys()].sort(), ["hoard", "other"]);
  });

  it("counts an objekt on two lists, or a seller with two, once", async () => {
    const top = fake({
      one: { seller: "ann", entries: [entry("a", "1")] },
      two: { seller: "ann", entries: [entry("a", "1"), entry("a", "2")] },
    });
    const scan = await scanSellers({ ...top, known: new Map() });
    assert.deepEqual(scan.sellers.get("a"), { sellers: 1, sole: "ann" });
  });

  it("keeps each copy's price, the lowest if it's on two lists", async () => {
    const top = fake({
      one: { seller: "ann", entries: [entry("a", "1", 9), entry("a", "2", 4)] },
      two: {
        seller: "ann",
        entries: [
          entry("a", "1", 7),
          entry("a", "3", null),
          entry("b", "two:0"),
        ],
      },
    });
    const scan = await scanSellers({ ...top, known: new Map() });
    assert.deepEqual(scan.asks.map((a) => [a.tokenId, a.price]).sort(), [
      ["1", 7],
      ["2", 4],
    ]);
    assert.equal(scan.unread.size, 0);
  });

  it("says whose list it couldn't read", async () => {
    const top = fake({ now: { seller: "ann", entries: [entry("a", "1")] } });
    const scan = await scanSellers({
      ...top,
      known: new Map(),
      readList: async () => {
        throw new Error("503");
      },
    });
    assert.deepEqual([...scan.unread], ["ann"]);
  });

  it("drops lists that are gone or hidden since", async () => {
    const top = fake({
      now: { seller: "ann", entries: [entry("a", "1")] },
      hidden: { seller: "bob", entries: [entry("a", "2")], hidden: true },
    });
    const scan = await scanSellers({
      ...top,
      known: new Map([
        ["now", list("ann")],
        ["hidden", list("bob")],
        ["gone", list("cat")],
      ]),
    });
    assert.deepEqual([...scan.lists.keys()], ["now"]);
    assert.deepEqual(scan.sellers.get("a"), { sellers: 1, sole: "ann" });
  });

  it("says nothing of a collection with a listing it can't find", async () => {
    const top = fake({ now: { seller: "ann", entries: [entry("a", "1")] } });
    top.market[0].count = 2;
    const scan = await scanSellers({ ...top, known: new Map() });
    assert.equal(scan.sellers.has("a"), false);
  });

  it("gives up when requests keep failing", async () => {
    const top = fake(
      Object.fromEntries(
        Array.from({ length: 60 }, (_, i) => [
          `l${i}`,
          { seller: `s${i}`, entries: [entry(`c${i}`, `${i}`)] },
        ]),
      ),
    );
    let tries = 0;
    await assert.rejects(
      scanSellers({
        ...top,
        known: new Map(),
        readListings: async () => {
          tries++;
          throw new Error("503");
        },
      }),
    );
    assert.ok(tries < 40);
  });
});
