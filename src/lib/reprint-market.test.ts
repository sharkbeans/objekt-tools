import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { MarketEntry } from "@/lib/inventory-market-api";
import { marketPrices } from "@/lib/inventory-pricing";
import { editionKey, fromEditionKey, isReprint } from "@/lib/reprint";
import {
  editionHistory,
  editionMarkets,
  listingStats,
  type SellerListing,
  splitMarket,
} from "@/lib/reprint-market";

const SLUG = "atom01-seoyeon-101z";
const ID = "Atom01 SeoYeon 101Z";
const RS = editionKey(SLUG, true);

const listing = (
  objekt: string,
  seller: string,
  price: number | null,
  currency = "USD",
  slug = SLUG,
  collectionId = ID,
): SellerListing => ({ slug, collectionId, objekt, seller, price, currency });

const entry = (slug: string, count: number, minPrice: number | null) =>
  ({ slug, count, minPrice, hasQyop: false, listedAt: 7 }) as MarketEntry;

const collection = (slug: string, collectionId: string) => ({
  slug,
  collectionId,
  artist: "triples",
  season: "Atom01",
  class: "First",
  onOffline: "online",
  member: "SeoYeon",
  collectionNo: "101Z",
});

describe("editionKey", () => {
  it("goes there and back, and leaves originals alone", () => {
    assert.equal(editionKey(SLUG, false), SLUG);
    assert.equal(editionKey(SLUG, undefined), SLUG);
    assert.deepEqual(fromEditionKey(SLUG), { id: SLUG, reprint: false });
    assert.deepEqual(fromEditionKey(RS), { id: SLUG, reprint: true });
  });
});

describe("editionMarkets", () => {
  const reprinted = new Set([ID]);

  it("gives originals and reprints their own floor and sellers", () => {
    const editions = editionMarkets(
      [
        listing("1", "ann", 20),
        listing("2", "bob", 25),
        listing("900", "bob", 3),
        listing("901", "bob", 1000, "KRW"),
        listing("902", "cat", null),
      ],
      reprinted,
      new Set(["900", "901", "902"]),
      { KRW: 0.0007 },
    );
    const { original, reprint } = editions.get(SLUG) ?? assert.fail();
    assert.deepEqual(original, {
      count: 2,
      minPrice: 20,
      sellers: 2,
      sole: null,
    });
    assert.equal(reprint.count, 3);
    assert.equal(reprint.minPrice?.toFixed(2), "0.70");
    assert.equal(reprint.sole, "bob");
  });

  it("counts a copy on two of a seller's lists once", () => {
    const editions = editionMarkets(
      [listing("1", "ann", 20), listing("1", "ann", 18)],
      reprinted,
      new Set(),
      {},
    );
    assert.equal(editions.get(SLUG)?.original.count, 1);
    assert.equal(editions.get(SLUG)?.original.minPrice, 18);
    assert.equal(editions.get(SLUG)?.reprint.minPrice, null);
  });

  it("skips collections that weren't reprinted", () => {
    const other = listing(
      "5",
      "ann",
      9,
      "USD",
      "atom02-x-101z",
      "Atom02 X 101Z",
    );
    assert.equal(editionMarkets([other], reprinted, new Set(), {}).size, 0);
  });
});

describe("splitMarket", () => {
  const other = collection("atom02-seoyeon-101z", "Atom02 SeoYeon 101Z");
  const whole = {
    collections: [collection(SLUG, ID), other],
    // The reprints' floor hides the originals'.
    market: new Map([
      [SLUG, entry(SLUG, 5, 0.7)],
      [other.slug, entry(other.slug, 1, 4)],
    ]),
    copies: new Map([
      [SLUG, 1500],
      [other.slug, 80],
    ]),
    sellers: new Map([
      [SLUG, { sellers: 3, sole: null }],
      [other.slug, { sellers: 1, sole: "ann" }],
    ]),
  };
  const editions = new Map([
    [
      SLUG,
      {
        original: { count: 2, minPrice: 20, sellers: 2, sole: null },
        reprint: { count: 3, minPrice: 0.7, sellers: 1, sole: "bob" },
      },
    ],
  ]);
  const reprinted = new Map([[ID, { total: 1400 }]]);

  it("leaves everything as it was without reprints", () => {
    assert.deepEqual(splitMarket(whole, new Map(), new Map()), whole);
  });

  it("makes a reprinted collection two", () => {
    const split = splitMarket(whole, reprinted, editions);
    assert.equal(split.market.get(SLUG)?.minPrice, 20);
    assert.equal(split.market.get(RS)?.minPrice, 0.7);
    assert.equal(split.copies.get(SLUG), 100);
    assert.equal(split.copies.get(RS), 1400);
    assert.deepEqual(split.sellers.get(RS), { sellers: 1, sole: "bob" });
    assert.deepEqual(
      split.collections.filter(isReprint).map((c) => c.slug),
      [RS],
    );
    assert.deepEqual(
      split.market.get(other.slug),
      whole.market.get(other.slug),
    );
    // What was passed in is shared, so mustn't change.
    assert.equal(whole.copies.get(SLUG), 1500);
  });

  it("has no market for an edition nobody lists", () => {
    const split = splitMarket(
      whole,
      reprinted,
      new Map([
        [
          SLUG,
          {
            original: { count: 0, minPrice: null, sellers: 0, sole: null },
            reprint: { count: 5, minPrice: 0.7, sellers: 3, sole: null },
          },
        ],
      ]),
    );
    assert.equal(split.market.has(SLUG), false);
    assert.equal(split.sellers.has(SLUG), false);
    assert.equal(split.market.get(RS)?.count, 5);
  });

  it("keeps the collection's floor until its listings have been read", () => {
    const split = splitMarket(whole, reprinted, new Map());
    assert.equal(split.market.get(SLUG)?.minPrice, 0.7);
    assert.equal(split.market.has(RS), false);
    assert.equal(split.copies.get(RS), 1400);
  });

  it("doesn't vouch for sellers when a listing is missing", () => {
    const split = splitMarket(
      { ...whole, sellers: new Map() },
      reprinted,
      editions,
    );
    assert.equal(split.sellers.size, 0);
    assert.equal(split.market.get(SLUG)?.minPrice, 20);
  });

  it("prices neither edition by the other", () => {
    const members = Array.from({ length: 12 }, (_, i) => ({
      ...collection(`atom01-m${i}-101z`, `Atom01 M${i} 101Z`),
      member: `M${i}`,
    }));
    const all = splitMarket(
      {
        collections: members,
        market: new Map(members.map((c) => [c.slug, entry(c.slug, 2, 1)])),
        copies: new Map(members.map((c) => [c.slug, 1600])),
        sellers: new Map(),
      },
      new Map(members.map((c) => [c.collectionId, { total: 1500 }])),
      new Map(
        members.map((c) => [
          c.slug,
          {
            original: { count: 1, minPrice: 30, sellers: 1, sole: "a" },
            reprint: { count: 1, minPrice: 1, sellers: 1, sole: "b" },
          },
        ]),
      ),
    );
    const floors = new Map(
      [...all.market].map(([slug, e]) => [slug, e.minPrice ?? 0]),
    );
    const { expected, flat } = marketPrices(
      all.collections,
      floors,
      all.copies,
    );
    const slug = members[0].slug;
    assert.equal(Math.round(expected.get(slug) ?? 0), 30);
    assert.equal(Math.round(expected.get(editionKey(slug, true)) ?? 0), 1);
    // 1,500 reprints are common; the 100 originals aren't.
    assert.equal(flat.has(slug), false);
    assert.equal(flat.get(editionKey(slug, true)), 1);
  });
});

describe("editionHistory", () => {
  const point = (date: string, floorUsd: number) => ({
    date,
    floorUsd,
    medianUsd: floorUsd,
    listingCount: 2,
  });
  const points = [
    point("2026-12-25", 20),
    point("2026-12-26", 21),
    point("2026-12-27", 2),
    point("2026-12-29", 1),
  ];
  const at = (minPrice: number | null) => ({ count: 4, minPrice });
  const floors = (list: { date: string; floorUsd: number }[]) =>
    list.map((p) => [p.date, p.floorUsd]);

  it("keeps originals clear of the reprints' floor", () => {
    assert.deepEqual(
      floors(editionHistory(points, false, at(22), "2026-12-30")),
      [
        ["2026-12-25", 20],
        ["2026-12-26", 21],
        ["2026-12-30", 22],
      ],
    );
  });

  it("starts reprints from today", () => {
    assert.deepEqual(
      floors(editionHistory(points, true, at(1), "2026-12-30")),
      [["2026-12-30", 1]],
    );
  });

  it("has nothing for a reprint nobody prices", () => {
    assert.deepEqual(editionHistory(points, true, undefined, "2026-12-30"), []);
    assert.equal(
      editionHistory(points, false, at(null), "2026-12-30").length,
      2,
    );
  });
});

describe("listingStats", () => {
  const l = (usdPrice: number | null, seller: string, isQyop = false) => ({
    usdPrice,
    isQyop,
    seller,
  });

  it("sums up the listings it's given", () => {
    assert.deepEqual(
      listingStats([l(4, "a"), l(2, "a"), l(9, "b", true), l(null, "c")]),
      {
        total: 4,
        floorPrice: 2,
        medianPrice: 3,
        maxPrice: 4,
        sellers: 3,
      },
    );
  });

  it("copes with none", () => {
    assert.deepEqual(listingStats([]), {
      total: 0,
      floorPrice: null,
      medianPrice: null,
      maxPrice: null,
      sellers: 0,
    });
  });
});
