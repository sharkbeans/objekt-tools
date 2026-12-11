import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  collectionView,
  DEFAULT_OWNED_SORT,
  defaultOwnedObjektQuery,
  formatOwnedSerial,
  hasOwnedObjektFilters,
  OWNED_DEFAULT_LIMIT,
  OWNED_MAX_LIMIT,
  objektsTabUrlSearch,
  ownedObjektSearchParams,
  parseOwnedObjektParams,
  seasonRank,
} from "@/lib/owned-objekt-params";

function parse(query: string) {
  const result = parseOwnedObjektParams(new URLSearchParams(query));
  assert.ok(result.ok, "expected the params to parse");
  return result.value;
}

describe("parseOwnedObjektParams", () => {
  it("defaults to every objekt, newest first, page 1", () => {
    const query = parse("");
    assert.equal(query.transferable, "all");
    assert.equal(query.sort, DEFAULT_OWNED_SORT);
    assert.equal(query.sort, "newest");
    assert.equal(query.page, 1);
    assert.equal(query.limit, OWNED_DEFAULT_LIMIT);
    assert.equal(hasOwnedObjektFilters(query), false);
  });

  it("reads filters, transferable, sort and page", () => {
    const query = parse(
      "q=+sy+divine+&artist=tripleS&member=SeoYeon&member=HyeRin&season=Divine01&class=First&on_offline=online&transferable=no&sort=serial_asc&page=3&limit=24",
    );
    assert.deepEqual(query.filters, {
      query: "sy divine",
      artist: ["tripleS"],
      member: ["SeoYeon", "HyeRin"],
      season: ["Divine01"],
      class: ["First"],
      onOffline: ["online"],
    });
    assert.equal(query.transferable, "no");
    assert.equal(query.sort, "serial_asc");
    assert.equal(query.page, 3);
    assert.equal(query.limit, 24);
    assert.equal(hasOwnedObjektFilters(query), true);
  });

  it("falls back to defaults for unknown or out-of-range values", () => {
    const query = parse(
      "transferable=maybe&sort=newest_acquired&page=-2&limit=0",
    );
    assert.equal(query.transferable, "all");
    assert.equal(query.sort, "newest");
    assert.equal(query.page, 1);
    assert.equal(query.limit, OWNED_DEFAULT_LIMIT);
  });

  it("caps the page size", () => {
    assert.equal(parse("limit=5000").limit, OWNED_MAX_LIMIT);
  });

  it("rejects a search query that is too long", () => {
    const result = parseOwnedObjektParams(
      new URLSearchParams({ q: "x".repeat(201) }),
    );
    assert.deepEqual(result, { ok: false, error: "Search query too long" });
  });

  it("rejects too many values for one filter", () => {
    const params = new URLSearchParams();
    for (let i = 0; i < 21; i++) params.append("member", `m${i}`);
    assert.deepEqual(parseOwnedObjektParams(params), {
      ok: false,
      error: "Too many filter values",
    });
  });

  it("drops duplicate filter values", () => {
    assert.deepEqual(parse("member=SeoYeon&member=SeoYeon").filters.member, [
      "SeoYeon",
    ]);
  });
});

describe("ownedObjektSearchParams", () => {
  it("leaves out defaults", () => {
    assert.equal(
      ownedObjektSearchParams(defaultOwnedObjektQuery()).toString(),
      "",
    );
  });

  it("round-trips through parseOwnedObjektParams", () => {
    const query = parse(
      "q=jw&artist=tripleS&season=Atom01&season=Binary01&on_offline=offline&transferable=yes&sort=member&page=4",
    );
    const again = parse(ownedObjektSearchParams(query).toString());
    assert.deepEqual(again, query);
  });

  it("adds the limit only when asked", () => {
    const query = { ...defaultOwnedObjektQuery(), limit: 30 };
    assert.equal(ownedObjektSearchParams(query).get("limit"), null);
    assert.equal(
      ownedObjektSearchParams(query, { includeLimit: true }).get("limit"),
      "30",
    );
  });
});

describe("formatOwnedSerial", () => {
  it("pads an exact serial", () => {
    assert.equal(formatOwnedSerial(123, false), "#00123");
  });

  it("marks an estimated serial as approximate", () => {
    assert.equal(formatOwnedSerial(123, true), "~#00123");
  });

  it("calls an estimated 0 unknown rather than #00000", () => {
    assert.equal(formatOwnedSerial(0, true), "Serial unknown");
  });
});

describe("seasonRank", () => {
  function ordered(seasons: string[]) {
    return [...seasons].sort((a, b) => seasonRank(a) - seasonRank(b));
  }

  it("orders tripleS/ARTMS seasons by cycle, then Atom → Ever", () => {
    assert.deepEqual(
      ordered(["Atom02", "Ever01", "Binary02", "Atom01", "Cream01"]),
      ["Atom01", "Cream01", "Ever01", "Atom02", "Binary02"],
    );
  });

  it("puts Winter26 between Autumn25 and Spring26", () => {
    assert.deepEqual(
      ordered([
        "Spring26",
        "Winter26",
        "Autumn26",
        "Summer25",
        "Autumn25",
        "Spring25",
      ]),
      ["Spring25", "Summer25", "Autumn25", "Winter26", "Spring26", "Autumn26"],
    );
  });

  it("ranks unknown season names lowest", () => {
    assert.equal(seasonRank("GNDSG"), 0);
  });
});

describe("collection page tabs", () => {
  it("opens Grids unless the URL asks for Value", () => {
    const view = (pathname: string, query: string) =>
      collectionView(pathname, new URLSearchParams(query));
    assert.equal(view("/@nick", ""), "progress");
    assert.equal(view("/@nick", "view=objekts&q=jw"), "progress");
    // The browser shows /@nick/value; the server sees the rewrite's param.
    assert.equal(view("/@nick/value", ""), "value");
    assert.equal(view("/%40nick/value", ""), "value");
    assert.equal(view("/collection/nick", "view=value"), "value");
    // Somebody whose nickname is "value".
    assert.equal(view("/@value", ""), "progress");
    assert.equal(view("/collection/value", ""), "progress");
  });

  const at = (pathname: string, search = "") => ({ pathname, search });

  it("writes the Objekts query when it differs from the URL", () => {
    assert.equal(
      objektsTabUrlSearch(at("/@nick"), "q=kotone+105"),
      "q=kotone+105",
    );
    assert.equal(
      objektsTabUrlSearch(at("/@nick", "?q=kotone+105"), "q=kotone+105"),
      null,
    );
  });

  it("never writes once the URL has switched to Grids", () => {
    // The bug: Objekts stayed mounted for a render after the switch and
    // wrote its query back, bouncing the user to Objekts again.
    assert.equal(objektsTabUrlSearch(at("/@nick/grids"), "q=kotone+105"), null);
    assert.equal(objektsTabUrlSearch(at("/@nick/grids"), ""), null);
    assert.equal(
      objektsTabUrlSearch(at("/collection/nick", "?view=progress"), ""),
      null,
    );
  });

  it("drops the old ?view=objekts now that Objekts is the default", () => {
    assert.equal(objektsTabUrlSearch(at("/@nick", "?view=objekts"), ""), "");
    assert.equal(
      objektsTabUrlSearch(at("/@nick", "?view=objekts&q=jw"), "q=jw"),
      "q=jw",
    );
  });
});
