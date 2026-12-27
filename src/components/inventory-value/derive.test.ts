import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  defaultFilters,
  type ObjektFilterState,
} from "@/components/objekt/objekt-filter-bar";
import type { ValuedCollection } from "@/lib/inventory-value";
import { filterCollections, movers, ofEdition, rowKey } from "./derive";

function collection(
  member: string,
  collectionNo: string,
  serials: number[],
  priceUsd: number | null = 2,
): ValuedCollection {
  return {
    collectionId: `Cream02 ${member} ${collectionNo}`,
    artist: "triples",
    member,
    season: "Cream02",
    collectionNo,
    class: "First",
    onOffline: collectionNo.endsWith("Z") ? "offline" : "online",
    serials: serials.map((serial) => ({ serial, estimated: false })),
    owned: serials.length,
    priceUsd,
    valueUsd: priceUsd === null ? null : priceUsd * serials.length,
  } as ValuedCollection;
}

const rows = [
  collection("SeoYeon", "101Z", [5, 50, 500]),
  collection("SeoYeon", "102A", [700], null),
  collection("JiWoo", "101Z", [20]),
];

const find = (filters: Partial<ObjektFilterState>) =>
  filterCollections(rows, { ...defaultFilters, ...filters });
const ids = (filters: Partial<ObjektFilterState>) =>
  find(filters).map((c) => `${c.member} ${c.collectionNo}`);

describe("filterCollections", () => {
  it("lets everything through, untouched, without a search", () => {
    assert.deepEqual(find({ search: "  " }), rows);
  });

  it("searches by member short name and collection code", () => {
    assert.deepEqual(ids({ search: "sy cc101" }), ["SeoYeon 101Z"]);
    assert.deepEqual(ids({ search: "jw, 102a" }), [
      "SeoYeon 102A",
      "JiWoo 101Z",
    ]);
    assert.deepEqual(ids({ search: "!sy" }), ["JiWoo 101Z"]);
    assert.deepEqual(ids({ search: "divine" }), []);
  });

  it("counts only the copies a serial search matches", () => {
    const [seoYeon, ...rest] = find({ search: "sy #1-100" });
    assert.deepEqual(rest, []);
    assert.equal(seoYeon.owned, 2);
    assert.equal(seoYeon.valueUsd, 4);
    assert.deepEqual(
      seoYeon.serials.map((s) => s.serial),
      [5, 50],
    );
    assert.equal(rows[0].owned, 3);
  });

  it("keeps an unpriced collection unpriced", () => {
    assert.equal(find({ search: "#700" })[0].valueUsd, null);
  });

  it("narrows by the dropdowns and the search together", () => {
    assert.deepEqual(ids({ member: ["SeoYeon"] }), [
      "SeoYeon 101Z",
      "SeoYeon 102A",
    ]);
    assert.deepEqual(ids({ search: "sy", on_offline: ["online"] }), [
      "SeoYeon 102A",
    ]);
  });
});

describe("ofEdition", () => {
  it("tells reprints from originals", () => {
    const both = [...rows, collection("SeoYeon", "101ZRS", [1])];
    const nos = (edition: Parameters<typeof ofEdition>[1]) =>
      ofEdition(both, edition).map((c) => c.collectionNo);
    assert.deepEqual(nos("reprints"), ["101ZRS"]);
    assert.deepEqual(nos("originals"), ["101Z", "102A", "101Z"]);
    assert.equal(nos("all").length, 4);
  });

  it("tells copies of one collection apart", () => {
    const original = collection("SeoYeon", "101Z", [5]);
    const reprint = { ...collection("SeoYeon", "101Z", [1400]), reprint: true };
    const both = [original, reprint];
    assert.deepEqual(ofEdition(both, "reprints"), [reprint]);
    assert.deepEqual(ofEdition(both, "originals"), [original]);
    assert.notEqual(rowKey(original), rowKey(reprint));
    const find = (search: string) =>
      filterCollections(both, { ...defaultFilters, search });
    assert.deepEqual(find("sy cc101rs"), [reprint]);
  });
});

describe("movers", () => {
  it("gives a move to the edition it's about", () => {
    const original = { ...collection("SeoYeon", "101Z", [5]), slug: "a" };
    const reprint = { ...original, reprint: true };
    const change = { slug: "a", fromDate: "2026-12-01", fromUsd: 4, toUsd: 2 };
    const history = {
      dates: ["2026-12-01"],
      priceFloorUsd: [0],
      held: null,
      changes: [
        { ...change, reprint: true },
        { ...change, reprint: false, toUsd: 8 },
      ],
    };
    const [up, down] = movers([original, reprint], history);
    assert.equal(up.collection, original);
    assert.equal(up.changeUsd, 4);
    assert.equal(down.collection, reprint);
  });
});
