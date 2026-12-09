import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  decodeOwnedChunk,
  OWNED_COPY_SERIAL_ESTIMATED,
  OWNED_COPY_TRANSFERABLE,
  type OwnedCollectionInfo,
  type OwnedObjekt,
  parseOwnedCursor,
} from "@/lib/owned-objekt-params";
import { filterOwnedObjekts, sortOwnedObjekts } from "@/lib/owned-objekt-view";

function collection(
  overrides: Partial<OwnedCollectionInfo> = {},
): OwnedCollectionInfo {
  return {
    collectionId: "Cream02 SeoYeon 503Z",
    artist: "triples",
    member: "SeoYeon",
    season: "Cream02",
    collectionNo: "503Z",
    class: "Motion",
    onOffline: "online",
    thumbnailImage: "thumb",
    frontImage: "front",
    backImage: "back",
    accentColor: "#fff",
    ...overrides,
  };
}

function objekt(
  objektId: string,
  overrides: Partial<OwnedObjekt> = {},
): OwnedObjekt {
  return {
    ...collection(),
    objektId,
    serial: 1,
    serialEstimated: false,
    transferable: true,
    ...overrides,
  };
}

const ids = (list: OwnedObjekt[]) => list.map((o) => o.objektId);

describe("decodeOwnedChunk", () => {
  it("joins each copy to its collection and reads its flags", () => {
    const decoded = decodeOwnedChunk({
      address: "0x1",
      summary: null,
      nextCursor: null,
      collections: [collection(), collection({ member: "Kaede" })],
      copies: [
        ["10", 1, 7, OWNED_COPY_TRANSFERABLE],
        ["9", 0, 0, OWNED_COPY_SERIAL_ESTIMATED],
        ["8", 5, 1, 0],
      ],
    });
    assert.deepEqual(
      decoded.map((o) => [
        o.objektId,
        o.member,
        o.serial,
        o.transferable,
        o.serialEstimated,
      ]),
      [
        ["10", "Kaede", 7, true, false],
        ["9", "SeoYeon", 0, false, true],
      ],
    );
  });
});

describe("parseOwnedCursor", () => {
  it("takes a token id and nothing else", () => {
    assert.equal(parseOwnedCursor("123456"), "123456");
    assert.equal(parseOwnedCursor(null), null);
    assert.equal(parseOwnedCursor(""), null);
    assert.equal(parseOwnedCursor("12a"), null);
    assert.equal(parseOwnedCursor("1".repeat(81)), null);
  });
});

describe("filterOwnedObjekts", () => {
  const list = [
    objekt("1", { serial: 5 }),
    objekt("2", { member: "Kaede", transferable: false }),
    objekt("3", { serial: 150 }),
  ];

  it("applies the search syntax and the transferable filter", () => {
    assert.deepEqual(
      ids(filterOwnedObjekts(list, { query: "#1-100" }, "all")),
      ["1", "2"],
    );
    assert.deepEqual(ids(filterOwnedObjekts(list, {}, "no")), ["2"]);
    assert.deepEqual(
      ids(filterOwnedObjekts(list, { member: ["SeoYeon"] }, "yes")),
      ["1", "3"],
    );
  });
});

describe("sortOwnedObjekts", () => {
  it("orders token ids as numbers", () => {
    const list = [objekt("999"), objekt("1000"), objekt("20")];
    assert.deepEqual(ids(sortOwnedObjekts(list, "newest")), [
      "1000",
      "999",
      "20",
    ]);
    assert.deepEqual(ids(sortOwnedObjekts(list, "oldest")), [
      "20",
      "999",
      "1000",
    ]);
  });

  it("puts unknown serials last either way", () => {
    const list = [
      objekt("1", { serial: 0, serialEstimated: true }),
      objekt("2", { serial: 50 }),
      objekt("3", { serial: 5 }),
    ];
    assert.deepEqual(ids(sortOwnedObjekts(list, "serial_asc")), [
      "3",
      "2",
      "1",
    ]);
    assert.deepEqual(ids(sortOwnedObjekts(list, "serial_desc")), [
      "2",
      "3",
      "1",
    ]);
  });

  it("orders seasons by release", () => {
    const list = [
      objekt("1", { season: "Atom02" }),
      objekt("2", { season: "Ever01" }),
      objekt("3", { season: "Cream01" }),
    ];
    assert.deepEqual(ids(sortOwnedObjekts(list, "season_desc")), [
      "1",
      "2",
      "3",
    ]);
    assert.deepEqual(ids(sortOwnedObjekts(list, "season_asc")), [
      "3",
      "2",
      "1",
    ]);
  });

  it("doesn't change the list it was given", () => {
    const list = [objekt("1"), objekt("2")];
    sortOwnedObjekts(list, "newest");
    assert.deepEqual(ids(list), ["1", "2"]);
  });
});
