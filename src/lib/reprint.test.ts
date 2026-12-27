import assert from "node:assert/strict";
import { after, describe, it } from "node:test";
import { objektKey } from "@/lib/discord/match";
import { extractPricing } from "@/lib/discord/price";
import { extractRemarks } from "@/lib/discord/remarks";
import { getCollectionEdition } from "@/lib/edition";
import { normalizeExternalListItem } from "@/lib/external-list.server";
import { getOnOffline } from "@/lib/filter-utils";
import { matchesInventoryFilters } from "@/lib/inventory-filter-match";
import { formatShortLabel } from "@/lib/objekt-label";
import { objektMatchesSearch } from "@/lib/objekt-search";
import { parsePastedTrade } from "@/lib/paste-parser";
import { groupAzVariants } from "@/lib/progress/az-groups";
import { isCollectionProgressCountable } from "@/lib/progress/countable";
import { redis } from "@/lib/redis";
import {
  collectionCode,
  isReprint,
  normalizeReprints,
  slotNumber,
  stripVariantSuffix,
} from "@/lib/reprint";
import { parseObjektSearchShortcuts } from "@/lib/trade/trade-search-shortcuts";

// external-list.server opens a Redis connection, which would keep the test
// process running for ever where Redis is up, as it is in CI.
after(() => {
  redis.disconnect();
});

// Every spelling Cosmo might plausibly use; none had been seen when written.
const SPELLINGS = [
  { collectionNo: "101RS", collectionId: "atom01-seoyeon-101rs" },
  { collectionNo: "101ZRS", collectionId: "atom01-seoyeon-101zrs" },
  { collectionNo: "101RSZ", collectionId: "atom01-seoyeon-101rsz" },
  { collectionNo: "101Z-RS", collectionId: "atom01-seoyeon-101z-rs" },
  { collectionNo: "101Z RS", collectionId: "Atom01 SeoYeon 101Z RS" },
  { collectionNo: "101Z (RS)", collectionId: "Atom01 SeoYeon 101Z (RS)" },
  { collectionNo: "101Z", collectionId: "Atom01 SeoYeon 101Z (RS)" },
  { collectionNo: "101Z", collectionId: "atom01-seoyeon-101z-rs" },
  { collectionNo: "101Z", collectionId: "atom01-rs-seoyeon-101z" },
];
const ORIGINAL = {
  collectionNo: "101Z",
  collectionId: "atom01-seoyeon-101z",
};

const codes = (line: string) =>
  parsePastedTrade(`HAVE\n${line}`).haves.map(
    (item) => `${item.season} ${item.collectionNo}`,
  );

describe("reading a reprint's collection number", () => {
  for (const card of SPELLINGS) {
    it(`${card.collectionNo} / ${card.collectionId}`, () => {
      assert.equal(isReprint(card), true);
      assert.equal(collectionCode(card), "101RS");
      assert.equal(slotNumber(card.collectionNo), "101");
      assert.equal(
        formatShortLabel({ ...card, member: "SeoYeon", season: "Atom01" }),
        "SeoYeon A101RS",
      );
      assert.equal(isCollectionProgressCountable(card), false);
      const groups = groupAzVariants([
        { ...ORIGINAL, season: "Atom01" },
        { ...card, season: "Atom01" },
      ]);
      assert.equal(groups.length, 2);
      assert.equal(
        getCollectionEdition({
          artist: "tripleS",
          class: "First",
          onOffline: "online",
          season: "Atom01",
          collectionNo: card.collectionNo,
        }),
        1,
      );
    });
  }

  it("leaves originals alone", () => {
    assert.equal(isReprint(ORIGINAL), false);
    assert.equal(collectionCode(ORIGINAL), "101");
    assert.equal(stripVariantSuffix("101A"), "101");
    assert.equal(stripVariantSuffix("101"), "101");
    assert.equal(isCollectionProgressCountable(ORIGINAL), true);
  });

  it("files a reprint with the Z objekts, as both are web-shop ones", () => {
    const item = { ...SPELLINGS[0], member: "SeoYeon", season: "Atom01" };
    assert.equal(
      getOnOffline(item as Parameters<typeof getOnOffline>[0]),
      getOnOffline({ ...item, ...ORIGINAL } as Parameters<
        typeof getOnOffline
      >[0]),
    );
  });

  it("keeps both rows when two share a number and a letter", () => {
    const rows = [
      { ...ORIGINAL, season: "Atom01" },
      { ...ORIGINAL, collectionId: "atom01-seoyeon-101z-2", season: "Atom01" },
    ];
    assert.equal(groupAzVariants(rows)[0].variants.length, 2);
  });
});

describe("reading reprints in a trade post", () => {
  const cases: [string, string[]][] = [
    ["SeoYeon A101RS", ["Atom01 101RS"]],
    ["SeoYeon a101rs", ["Atom01 101RS"]],
    ["SeoYeon A101-RS", ["Atom01 101RS"]],
    ["SeoYeon A101 RS", ["Atom01 101RS"]],
    ["SeoYeon A101Z RS", ["Atom01 101RS"]],
    ["SeoYeon A101 (RS)", ["Atom01 101RS"]],
    ["SeoYeon A101(RS only)", ["Atom01 101RS"]],
    ["SeoYeon RS A101 A102", ["Atom01 101RS", "Atom01 102RS"]],
    ["RS SeoYeon A101 102", ["Atom01 101RS", "Atom01 102RS"]],
    ["RS A101 OG A102", ["Atom01 101RS", "Atom01 102"]],
    [
      "SeoYeon A101RS A102 B103RS",
      ["Atom01 101RS", "Atom01 102", "Binary01 103RS"],
    ],
    ["SeoYeon A101RS 102RS", ["Atom01 101RS", "Atom01 102RS"]],
    ["SeoYeon A101-A103 RS", ["Atom01 101RS", "Atom01 102RS", "Atom01 103RS"]],
    ["SeoYeon A101RS-A102RS", ["Atom01 101RS", "Atom01 102RS"]],
    ["SeoYeon A101RS/B102RS", ["Atom01 101RS", "Binary01 102RS"]],
    ["SeoYeon a/b101RS", ["Atom01 101RS", "Binary01 101RS"]],
    // Only the nearest code: the other reading is a guess.
    ["SeoYeon A101 A102 RS", ["Atom01 101", "Atom01 102RS"]],
    // Not reprints.
    ["SeoYeon A101 no RS", ["Atom01 101"]],
    ["no RS SeoYeon A101", ["Atom01 101"]],
    ["SeoYeon A101 Rs 1500", ["Atom01 101"]],
    ["SeoYeon A101 offers", ["Atom01 101"]],
    ["SeoYeon CC101 CC102 x2", ["Cream02 101", "Cream02 102"]],
  ];
  for (const [line, expected] of cases)
    it(line, () => assert.deepEqual(codes(line), expected));

  it("keeps the quantity", () => {
    for (const line of ["SeoYeon A101RSx2", "SeoYeon A101 x2 RS"]) {
      const [item] = parsePastedTrade(`HAVE\n${line}`).haves;
      assert.equal(item.collectionNo, "101RS", line);
      assert.equal(item.quantity, 2, line);
    }
  });

  it("leaves lines without RS byte for byte", () => {
    const line = "SeoYeon CC101 (for sco offers) $5.5 ×2";
    assert.equal(normalizeReprints(line), line);
  });

  it("does not turn a price into a reprint", () => {
    assert.equal(
      normalizeReprints("RS A101 $300 A102 150$"),
      "A101RS $300 A102RS 150$",
    );
  });
});

describe("matching", () => {
  const key = (line: string) =>
    objektKey(parsePastedTrade(`HAVE\n${line}`).haves[0]);

  it("never matches a reprint to the original", () => {
    assert.notEqual(key("SeoYeon A101RS"), key("SeoYeon A101"));
    assert.equal(key("SeoYeon A101 (RS)"), key("SeoYeon A101RS"));
    assert.equal(
      key("SeoYeon A101RS"),
      objektKey({
        member: "SeoYeon",
        season: "Atom01",
        collectionNo: "101ZRS",
      }),
    );
  });

  it("tells an owned reprint from the original by its id alone", () => {
    for (const row of SPELLINGS) {
      const owned = { member: "SeoYeon", season: "Atom01", ...row };
      assert.equal(objektKey(owned), key("SeoYeon A101RS"), row.collectionId);
    }
    assert.equal(
      objektKey({ member: "SeoYeon", season: "Atom01", ...ORIGINAL }),
      key("SeoYeon A101"),
    );
  });

  it("files prices and remarks under the reprint", () => {
    const rs = key("SeoYeon A101RS") as string;
    const og = key("SeoYeon A101") as string;
    const pricing = extractPricing("SeoYeon A101 RS $5", ["SeoYeon"]);
    assert.equal(pricing.byKey[rs]?.[0].amount, 5);
    assert.equal(pricing.byKey[og], undefined);
    const remarks = extractRemarks("SeoYeon A101 (RS) unscanned", ["SeoYeon"]);
    assert.deepEqual(remarks.get(rs), ["unscanned"]);
    assert.equal(remarks.has(og), false);
  });

  it("imports reprints from other sites' lists", () => {
    const item = normalizeExternalListItem({
      member: "SeoYeon",
      season: "Atom01",
      collectionNo: "101RS",
    });
    assert.equal(item?.collectionNo, "101RS");
    const bySlug = normalizeExternalListItem({
      member: "SeoYeon",
      season: "Atom01",
      collectionNo: "101Z",
      slug: "atom01-seoyeon-101z-rs",
    });
    assert.equal(bySlug?.collectionNo, "101RS");
    const original = normalizeExternalListItem({
      member: "SeoYeon",
      season: "Atom01",
      ...ORIGINAL,
    });
    assert.equal(original?.collectionNo, "101");
  });
});

describe("searching", () => {
  const card = (row: { collectionNo: string; collectionId: string }) => ({
    ...row,
    member: "SeoYeon",
    season: "Atom01",
    class: "First",
    artist: "tripleS",
  });

  it("finds an owned reprint in the inventory by its code", () => {
    const find = (row: (typeof SPELLINGS)[number], query: string) =>
      matchesInventoryFilters(
        { ...card(row), onOffline: "online", serial: 1 },
        { query },
      );
    for (const row of SPELLINGS) {
      assert.equal(find(row, "101RS"), true, row.collectionId);
      assert.equal(find(row, "102RS"), false, row.collectionId);
      assert.equal(find(row, "!101RS"), false, row.collectionId);
    }
    assert.equal(find(ORIGINAL, "101RS"), false);
    assert.equal(find(ORIGINAL, "101Z"), true);
  });

  it("finds both by number and the reprint alone by its code", () => {
    for (const row of SPELLINGS) {
      const rs = card(row);
      assert.equal(objektMatchesSearch(rs, "a101"), true, row.collectionId);
      assert.equal(objektMatchesSearch(rs, "a101rs"), true, row.collectionId);
    }
    for (const row of SPELLINGS.filter((s) => /^101Z/.test(s.collectionNo))) {
      const rs = card(row);
      assert.equal(objektMatchesSearch(rs, "a101zrs"), true, row.collectionId);
      assert.equal(objektMatchesSearch(rs, "b101zrs"), false, row.collectionId);
    }
    assert.equal(objektMatchesSearch(card(ORIGINAL), "a101zrs"), false);
    assert.equal(objektMatchesSearch(card(ORIGINAL), "a101"), true);
    assert.equal(objektMatchesSearch(card(ORIGINAL), "a101rs"), false);
  });

  it("reads a101rs as a season and a number", () => {
    const parsed = parseObjektSearchShortcuts("a101rs");
    assert.deepEqual(parsed.season, ["Atom01"]);
    assert.equal(parsed.effectiveSearch, "101RS");
  });
});
