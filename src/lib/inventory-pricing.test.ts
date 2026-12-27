import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  fairPrice,
  fitExpectedPrices,
  flatPrices,
  followMembers,
  guessPastSellers,
  guessSellers,
  marketMove,
  marketPrices,
  type PricingCollection,
  pastPrice,
  trustFor,
} from "@/lib/inventory-pricing";

const near = (actual: number | null | undefined, expected: number, by = 0.01) =>
  assert.ok(
    actual != null && Math.abs(actual - expected) <= by,
    `${actual} is not within ${by} of ${expected}`,
  );

const MEMBERS = ["JooBin", "SeoYeon", "YooYeon", "Nien", "SoHyun", "HaYeon"];

function collection(
  member: string,
  collectionNo: string,
  over: Partial<PricingCollection> = {},
): PricingCollection {
  return {
    slug: `binary02-${member}-${collectionNo}`.toLowerCase(),
    artist: "triples",
    season: "Binary02",
    class: "Double",
    onOffline: "online",
    member,
    collectionNo,
    ...over,
  };
}

/** Every member's `nos`, priced by `price`, with `copies` minted each. */
function market(
  nos: string[],
  price: (c: PricingCollection) => number | null,
  copies: (c: PricingCollection) => number = () => 800,
  by?: Parameters<typeof fitExpectedPrices>[3],
) {
  const collections = nos.flatMap((no) =>
    MEMBERS.map((m) => collection(m, no)),
  );
  const floors = new Map<string, number>();
  for (const c of collections) {
    const p = price(c);
    if (p !== null) floors.set(c.slug, p);
  }
  return fitExpectedPrices(
    collections,
    floors,
    new Map(collections.map((c) => [c.slug, copies(c)])),
    by,
  );
}

describe("expected prices", () => {
  it("ignores one troll ask among its peers", () => {
    const expected = market(["316Z", "317Z", "318Z"], (c) =>
      c.slug === "binary02-joobin-317z" ? 3000 : 1.5,
    );
    near(expected.get("binary02-joobin-317z"), 1.5);
    near(expected.get("binary02-nien-317z"), 1.5);
  });

  it("estimates a collection nobody sells", () => {
    const expected = market(["316Z", "317Z"], (c) =>
      c.slug === "binary02-nien-317z" ? null : 2,
    );
    near(expected.get("binary02-nien-317z"), 2);
  });

  it("follows a drop that's dearer across members", () => {
    const expected = market(["315Z", "316Z", "317Z"], (c) =>
      c.collectionNo === "317Z" ? 12 : 1.5,
    );
    assert.ok((expected.get("binary02-joobin-317z") ?? 0) > 5);
    near(expected.get("binary02-joobin-316z"), 1.5, 0.3);
  });

  it("tells a rare copy's price from a common one's in the same drop", () => {
    const rare = (c: PricingCollection) =>
      c.collectionNo === "302Z" && c.member !== "HaYeon";
    const expected = market(
      ["301Z", "302Z", "303Z"],
      (c) => (rare(c) ? 250 : 2),
      (c) => (rare(c) ? 40 : 800),
    );
    assert.ok((expected.get("binary02-joobin-302z") ?? 0) > 100);
    assert.ok((expected.get("binary02-hayeon-302z") ?? 99) < 10);
  });

  describe("when one seller asks for most of a rare drop", () => {
    const rare = (c: PricingCollection) => c.collectionNo === "302Z";
    const expectedFor = (soleSellers?: Map<string, string>) =>
      market(
        ["301Z", "302Z", "303Z", "304Z", "305Z"],
        (c) => (rare(c) ? (c.member === "HaYeon" ? 40 : 600) : 30),
        () => 40,
        { soleSellers },
      ).get("binary02-joobin-302z") ?? 0;
    const hoard = (seller: (member: string) => string) =>
      new Map(
        MEMBERS.filter((m) => m !== "HaYeon").map((m) => [
          collection(m, "302Z").slug,
          seller(m),
        ]),
      );

    it("gives them one vote, not five", () => {
      assert.ok(expectedFor() > 200);
      assert.ok(expectedFor(hoard(() => "0xhoarder")) < 60);
    });

    it("still counts five different sellers as five", () => {
      near(expectedFor(hoard((m) => `0x${m}`)), expectedFor());
    });
  });

  it("hears collections with more sellers louder", () => {
    // Two of every member's three ask $1 from five sellers, the rest $9 from
    // one each: more asks, but fewer sellers.
    const deep = (c: PricingCollection) =>
      c.member === "JooBin" || c.member === "Nien";
    const expectedFor = (sellers?: Map<string, number>) =>
      market(
        ["316Z", "317Z", "318Z"],
        (c) => (deep(c) ? 1 : 9),
        () => 800,
        { sellers },
      ).get("binary02-hayeon-317z") ?? 0;
    const counts = new Map(
      ["316Z", "317Z", "318Z"].flatMap((no) =>
        MEMBERS.map((m) => {
          const c = collection(m, no);
          return [c.slug, deep(c) ? 5 : 1] as const;
        }),
      ),
    );
    assert.ok(expectedFor(counts) < expectedFor() / 2);
  });

  it("learns a member's price in one season", () => {
    // One member's common objekts are dearer in this season but not others.
    const seasons = ["Binary01", "Binary02", "Divine01", "Divine02"];
    const collections = seasons.flatMap((season) =>
      ["301Z", "302Z", "303Z", "304Z", "305Z", "306Z"].flatMap((no) =>
        MEMBERS.map((m) =>
          collection(m, no, {
            season,
            slug: `${season}-${m}-${no}`.toLowerCase(),
          }),
        ),
      ),
    );
    const asked = "binary02-joobin-303z";
    const expectedAt = (copies: number) =>
      fitExpectedPrices(
        collections,
        new Map(
          collections
            .filter((c) => c.slug !== asked)
            .map((c) => [
              c.slug,
              c.member === "JooBin" && c.season === "Binary02" ? 6 : 2,
            ]),
        ),
        new Map(collections.map((c) => [c.slug, copies])),
      ).get(asked) ?? 0;
    assert.ok(expectedAt(800) > 2.5);
    assert.ok(expectedAt(150) < 2.5);
  });

  it("doesn't take a Premier with many copies for an ordinary objekt", () => {
    const premiers = MEMBERS.map((m) =>
      collection(m, "402Z", { class: "Premier", slug: `premier-${m}` }),
    );
    const many = collection("SeoYeon", "401A", {
      class: "Premier",
      onOffline: "offline",
      slug: "many",
    });
    const ordinary = ["316Z", "317Z", "318Z"].flatMap((no) =>
      MEMBERS.map((m) => collection(m, no)),
    );
    const all = [...premiers, many, ...ordinary];
    const expected = fitExpectedPrices(
      all,
      new Map([
        ...premiers.map((c) => [c.slug, 80] as const),
        ...ordinary.map((c) => [c.slug, 2] as const),
      ]),
      new Map(
        all.map((c) => [
          c.slug,
          c.class === "Premier" && c !== many ? 60 : 600,
        ]),
      ),
    );
    assert.ok((expected.get("many") ?? 0) > 50);
    assert.ok((expected.get("binary02-joobin-317z") ?? 99) < 5);
  });

  it("prices a physical series alike however many are scanned", () => {
    // SeoYeon's Binary01 116A (19 scanned) read $197 and her 111A (20) $17,
    // from digital objekts with under 20 copies at $150.
    const physical = ["110A", "111A", "112A", "116A"].flatMap((no) =>
      MEMBERS.map((m) =>
        collection(m, no, { class: "First", onOffline: "offline" }),
      ),
    );
    const digital = ["320Z", "321Z"].flatMap((no) =>
      MEMBERS.map((m) => collection(m, no)),
    );
    const few = "binary02-seoyeon-116a";
    const twin = "binary02-seoyeon-111a";
    const all = [...physical, ...digital];
    const copies = new Map([
      ...physical.map((c): [string, number] => [c.slug, 28]),
      ...digital.map((c): [string, number] => [c.slug, 14]),
      [few, 19],
      [twin, 20],
    ]);
    const floors = new Map([
      ...physical
        .filter((c) => c.member !== "SeoYeon")
        .map((c): [string, number] => [c.slug, 15]),
      ...digital.map((c): [string, number] => [c.slug, 150]),
    ]);
    const expected = fitExpectedPrices(all, floors, copies);
    near(expected.get(few), expected.get(twin) ?? 0);
    near(expected.get(few), 15, 3);
  });

  it("has nothing to say without priced peers", () => {
    const lonely = collection("JooBin", "000Z", {
      slug: "lonely",
      season: "Atom01",
      class: "Zero",
    });
    const expected = fitExpectedPrices(
      [lonely],
      new Map([["lonely", 200_000]]),
      new Map(),
    );
    assert.equal(expected.has("lonely"), false);
    assert.equal(fitExpectedPrices([lonely], new Map(), new Map()).size, 0);
  });
});

describe("rare objekts", () => {
  // SeoYeon's Premiers are dearer than other members'; hers in one season
  // isn't on sale.
  const SEASONS = ["Atom02", "Binary02", "Cream02", "Divine02"];
  const premier = (member: string, season: string, no = "402Z") =>
    collection(member, no, {
      season,
      class: "Premier",
      slug: `${season}-${member}-${no}`.toLowerCase(),
      createdAt: `202${SEASONS.indexOf(season)}-01-01T00:00:00Z`,
    });
  const collections = SEASONS.flatMap((season) =>
    ["SeoYeon", "JooBin", "Nien"].flatMap((m) => [
      premier(m, season, "401A"),
      premier(m, season),
    ]),
  );
  const expected = new Map(collections.map((c) => [c.slug, 100]));
  const priced = (
    floors: Record<string, number>,
    minted: Record<string, number> = {},
  ) =>
    followMembers(
      collections,
      new Map(Object.entries(floors)),
      new Map(collections.map((c) => [c.slug, minted[c.slug] ?? 60])),
      expected,
    );
  const wanted = premier("SeoYeon", "Binary02").slug;
  const at = (...args: Parameters<typeof priced>) =>
    priced(...args).get(wanted);

  it("go for what the member's others in that season do", () => {
    near(at({ "binary02-seoyeon-401a": 150 }), 150);
    // Other members' don't come into it.
    near(at({ "binary02-joobin-401a": 150 }), 100);
  });

  it("look to the seasons either side when there are none", () => {
    const both = at({
      "atom02-seoyeon-402z": 200,
      "cream02-seoyeon-402z": 200,
    });
    assert.ok(both != null && both > 150 && both < 200);
    // Nearer ones first, and two seasons off is too far.
    near(
      at({ "binary02-seoyeon-401a": 150, "cream02-seoyeon-402z": 300 }),
      150,
    );
    near(at({ "divine02-seoyeon-402z": 200 }), 100);
  });

  it("aren't compared with ones far more common", () => {
    near(
      at({ "binary02-seoyeon-401a": 35 }, { "binary02-seoyeon-401a": 600 }),
      100,
    );
  });

  it("follow Premiers however many there are, if as many", () => {
    const minted = { "binary02-seoyeon-401a": 600, [wanted]: 500 };
    near(at({ "binary02-seoyeon-401a": 150 }, minted), 150);
  });

  it("aren't moved more than 3x by one wild ask", () => {
    near(at({ "binary02-seoyeon-401a": 9000 }), 300);
  });

  describe("of other classes", () => {
    const double = (no: string) =>
      collection("SeoYeon", no, {
        slug: `double-${no}`,
        createdAt: "2026-01-01T00:00:00Z",
      });
    const doubles = [double("316Z"), double("317Z")];
    const priceOf = (minted: number, others: number) =>
      followMembers(
        doubles,
        new Map([["double-317Z", 60]]),
        new Map([
          ["double-316Z", minted],
          ["double-317Z", others],
        ]),
        new Map(doubles.map((c) => [c.slug, 30])),
      ).get("double-316Z");

    it("follow ones about as rare", () => {
      near(priceOf(60, 100), 60);
      near(priceOf(60, 600), 30);
    });

    it("stay as they were when they aren't rare", () => {
      near(priceOf(800, 800), 30);
    });

    // SooMin Binary01 318Z: one seller asks $350 for SooMin's 321Z, but
    // similar objekts of other members' are about $130.
    describe("with similar ones of other members'", () => {
      const wanted = double("316Z");
      const at = (members: string[]) => {
        const similar = members.map((m) => collection(m, "316Z"));
        const all = [...doubles, ...similar];
        return followMembers(
          all,
          new Map([
            ["double-317Z", 350],
            ...similar.map((c) => [c.slug, 130]),
          ] as [string, number][]),
          new Map(all.map((c) => [c.slug, 19])),
          new Map(all.map((c) => [c.slug, 130])),
        ).get(wanted.slug);
      };

      it("go by those first", () => {
        near(at(["JooBin", "YooYeon", "Nien"]), 130);
        // SeoYeon's 317Z is similar too, so two more would be enough.
        near(at(["JooBin"]), 350);
      });
    });
  });
});

describe("flat prices", () => {
  const nos = ["101Z", "102Z", "103Z", "104Z"];
  const collections = nos.flatMap((no) =>
    MEMBERS.map((m) => collection(m, no)),
  );
  const flat = (minted: number, count = collections.length) =>
    flatPrices(
      collections,
      new Map(
        collections
          .slice(0, count)
          .map((c, i) => [c.slug, i === 0 ? 0.01 : i < 6 ? 1 : 3]),
      ),
      new Map(collections.map((c) => [c.slug, minted])),
    );

  it("are the cheapest going, whatever one stray ask says", () => {
    near(flat(5000).get(collection("JooBin", "104Z").slug), 1);
  });

  it("are only for common objekts, and need a few asks", () => {
    assert.equal(flat(500).size, 0);
    assert.equal(flat(5000, 2).size, 0);
  });
});

describe("originals and reprints", () => {
  const nos = ["101Z", "102Z", "103Z", "104Z"];
  const make = (no: string, reprint: boolean, season = "Binary02") =>
    MEMBERS.map((m) => {
      const c = collection(m, no, { season, class: "First" });
      const slug = `${season}-${m}-${no}`.toLowerCase();
      return {
        ...c,
        slug: reprint ? `${slug}-rs` : slug,
        // The same number: only the id says which is the reprint.
        collectionId: `${season} ${m} ${no}${reprint ? " RS" : ""}`,
        createdAt: reprint ? "2026-12-28" : "2025-06-01",
      };
    });
  const originals = nos.flatMap((no) => make(no, false));
  const reprints = nos.flatMap((no) => make(no, true));
  const all = [...originals, ...reprints];
  const minted = (n: number) => new Map(all.map((c) => [c.slug, n]));
  // One original and one reprint are left without a floor.
  const [og, rs] = [originals[0].slug, reprints[0].slug];
  const floors = new Map([
    ...originals.slice(1).map((c) => [c.slug, 20] as const),
    ...reprints.slice(1).map((c) => [c.slug, 2] as const),
  ]);

  it("are each estimated from their own kind", () => {
    const { expected } = marketPrices(all, floors, minted(800));
    near(expected.get(og), 20);
    near(expected.get(rs), 2);
  });

  it("have a flat each", () => {
    const { flat } = marketPrices(all, floors, minted(5000));
    near(flat.get(og), 20);
    near(flat.get(rs), 2);
  });

  it("leave the originals' prices as they were before any reprint", () => {
    const before = marketPrices(originals, floors, minted(800));
    const after = marketPrices(all, floors, minted(800));
    for (const { slug } of originals) {
      assert.equal(after.expected.get(slug), before.expected.get(slug));
    }
  });

  it("don't give a reprint the original's price when no others are priced", () => {
    const onlyOriginals = new Map([...floors].filter(([, usd]) => usd === 20));
    const { expected, flat } = marketPrices(all, onlyOriginals, minted(5000));
    assert.equal(expected.has(rs), false);
    assert.equal(flat.has(rs), false);
    near(expected.get(og), 20);
  });
});

describe("fair price", () => {
  it("is the lowest ask with five sellers, whatever's expected", () => {
    near(fairPrice({ floor: 30, copies: 500, sellers: 5, expected: 1.5 }), 30);
    near(fairPrice({ floor: 30, copies: 500, sellers: 9, expected: 1.5 }), 30);
  });

  it("barely moves for one seller's $3,000 ask", () => {
    near(
      fairPrice({ floor: 3000, copies: 500, sellers: 1, expected: 1.5 }),
      2.24,
    );
  });

  it("gets closer to the ask with each seller", () => {
    const at = (sellers: number) =>
      fairPrice({ floor: 10, copies: 500, sellers, expected: 3 }) ?? 0;
    for (let n = 1; n < 5; n++) assert.ok(at(n) < at(n + 1));
    assert.ok(at(1) > 3 && at(1) < 5);
  });

  it("never exceeds the lowest ask", () => {
    for (let sellers = 0; sellers <= 6; sellers++) {
      near(fairPrice({ floor: 2, copies: 500, sellers, expected: 50 }), 2);
    }
  });

  it("needs three sellers when there's nothing to compare with", () => {
    assert.equal(
      fairPrice({
        floor: 200_000,
        copies: 500,
        sellers: 2,
        expected: undefined,
      }),
      null,
    );
    near(
      fairPrice({ floor: 9, copies: 500, sellers: 3, expected: undefined }),
      9,
    );
  });
});

describe("past price", () => {
  const seoyeon = { priceNow: 2.5, floorNow: 2.5, sellersNow: 5, copies: 500 };

  it("doubts a price one seller set", () => {
    // SeoYeon Binary01 211A: a lone $10 ask, $2.50 a month later.
    near(pastPrice({ ...seoyeon, floorThen: 10, sellersThen: 1 }), 3.54);
  });

  it("believes a move five sellers back at both ends", () => {
    near(pastPrice({ ...seoyeon, floorThen: 10, sellersThen: 5 }), 10);
  });

  it("doubts rises as much as drops", () => {
    const then = pastPrice({
      priceNow: 10,
      floorNow: 10,
      sellersNow: 5,
      floorThen: 2.5,
      sellersThen: 1,
      copies: 500,
    });
    near(10 / then, 3.54 / 2.5);
  });

  it("doesn't move when only the seller count did", () => {
    const then = pastPrice({
      priceNow: 3.8,
      floorNow: 10,
      sellersNow: 1,
      floorThen: 10,
      sellersThen: 5,
      copies: 500,
    });
    near(then, 3.8);
  });
});

describe("market move", () => {
  it("is none without collections, and little from a few", () => {
    assert.equal(marketMove([]), 1);
    assert.ok(marketMove([{ ratio: 2, trust: 1 }]) < 1.2);
  });

  it("is what trusted collections did, whatever the rest ask", () => {
    const moves = [
      ...Array.from({ length: 50 }, () => ({ ratio: 1.2, trust: 1 })),
      ...Array.from({ length: 50 }, () => ({ ratio: 100, trust: 0 })),
    ];
    near(marketMove(moves), 1.2, 0.02);
  });

  it("moves a past price only as far as its own ask isn't trusted", () => {
    const day = { priceNow: 2, floorNow: 4, floorThen: 4, copies: 500 };
    const at = (sellers: number) =>
      pastPrice({
        ...day,
        sellersNow: sellers,
        sellersThen: sellers,
        market: 1.5,
      });
    near(at(5), 2);
    assert.ok(at(1) > 2.5 && at(1) < 3);
  });

  it("can't lift a past price above that day's lowest ask", () => {
    const then = pastPrice({
      priceNow: 2,
      floorNow: 2,
      sellersNow: 1,
      floorThen: 2,
      sellersThen: 1,
      copies: 5000,
      market: 1.5,
    });
    near(then, 2);
  });
});

describe("seller guesses", () => {
  it("rise with listings and start at none", () => {
    assert.equal(guessSellers(0), 0);
    let last = 0;
    for (let n = 1; n < 40; n++) {
      assert.ok(guessSellers(n) >= last && guessSellers(n) <= n);
      last = guessSellers(n);
    }
  });

  it("assume a single ask when floor and median match", () => {
    assert.equal(
      guessPastSellers({ floorUsd: 10, medianUsd: 10, listingCount: 2 }),
      1,
    );
    assert.equal(
      guessPastSellers({ floorUsd: 5, medianUsd: 7.5, listingCount: 3 }),
      2,
    );
  });
});

describe("trust", () => {
  it("is none without sellers and full with five", () => {
    for (const copies of [5, 50, 150, 500, 5000, undefined]) {
      assert.equal(trustFor(0, copies), 0);
      for (let n = 0; n < 5; n++) {
        assert.ok(trustFor(n, copies) < trustFor(n + 1, copies));
      }
      near(trustFor(5, copies), 1, 1e-9);
      near(trustFor(50, copies), 1, 1e-9);
    }
  });

  it("goes further on rare objekts than common ones", () => {
    for (const n of [1, 2, 3, 4]) {
      assert.ok(trustFor(n, 50) > trustFor(n, 500));
      assert.ok(trustFor(n, 500) > trustFor(n, 5000));
    }
  });
});
