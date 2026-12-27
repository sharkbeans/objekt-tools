import assert from "node:assert/strict";
import { test } from "node:test";
import { parseOffering } from "@/lib/discord/match";
import { deskLabel } from "@/lib/discord/trade-desk";
import { matchesDeskQuery, parseDeskQuery, pinMatches } from "./desk-search";

const cards = parseOffering(
  "SeoYeon CC344 345 346\nMayu CC344\nMayu AA101\nSeoYeon AA101",
);
const find = (search: string) =>
  cards
    .filter((card) => matchesDeskQuery(card, parseDeskQuery(search)))
    .map(deskLabel);

test("multiple codes mean either card, preserving the member and season", () => {
  assert.deepEqual(find("seoyeon cc344 345"), [
    "SeoYeon CC344",
    "SeoYeon CC345",
  ]);
  assert.deepEqual(find("sy cc344-345"), find("seoyeon cc344 345"));
});

test("multi-member wants keep each member paired with their own codes", () => {
  const expected = ["SeoYeon CC344", "Mayu AA101"];
  assert.deepEqual(find("SeoYeon CC344\nMayu AA101"), expected);
  assert.deepEqual(find("SeoYeon CC344, Mayu AA101"), expected);
});

test("bare codes work without a member, and variants share collection identity", () => {
  assert.deepEqual(find("cc344 345"), [
    "SeoYeon CC344",
    "SeoYeon CC345",
    "Mayu CC344",
  ]);
  assert.deepEqual(find("sy cc344z"), ["SeoYeon CC344"]);
});

test("a plain code finds the original and its reprint, an RS code the reprint alone", () => {
  const both = parseOffering("SeoYeon A101\nSeoYeon A101 RS\nSeoYeon A102");
  const labels = (search: string) =>
    both
      .filter((card) => matchesDeskQuery(card, parseDeskQuery(search)))
      .map(deskLabel);
  assert.deepEqual(labels("seoyeon a101"), ["SeoYeon A101", "SeoYeon A101RS"]);
  assert.deepEqual(labels("a101"), ["SeoYeon A101", "SeoYeon A101RS"]);
  assert.deepEqual(labels("seoyeon a101rs"), ["SeoYeon A101RS"]);
});

test("member, season, partial-code and empty searches still work", () => {
  assert.equal(find("sy").length, 4);
  assert.equal(find("aa").length, 2);
  assert.equal(find("34").length, 4);
  assert.equal(find("").length, cards.length);
  assert.deepEqual(find("unlisted"), []);
});

test("pinned matches lead, and both groups keep their order", () => {
  const ranked = cards.map((item) => ({ item }));
  const order = (search: string | null) =>
    pinMatches(ranked, search === null ? null : parseDeskQuery(search)).map(
      (card) => deskLabel(card.item),
    );
  assert.deepEqual(order("Mayu CC344, SeoYeon AA101"), [
    "Mayu CC344",
    "SeoYeon AA101",
    "SeoYeon CC344",
    "SeoYeon CC345",
    "SeoYeon CC346",
    "Mayu AA101",
  ]);
  assert.deepEqual(order(null), cards.map(deskLabel));
});
