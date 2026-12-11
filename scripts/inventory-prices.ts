// Checks on how inventory value prices objekts. See docs/inventory-value.md.
//
//   npm run inventory:check
//     How far prices land from real floors, when each floor is hidden first.
//   npm run inventory:check -- binary02-seoyeon-402z
//     Why one objekt is priced as it is.
//
// Reads objekt.top's public API: 3 requests, 4 with a slug.

import {
  getJson,
  getListings,
  type MarketEntry,
} from "@/lib/inventory-market-api";
import {
  fairPrice,
  fitExpectedPrices,
  flatPrices,
  followMembers,
  guessSellers,
  type PricingCollection,
  trustFor,
} from "@/lib/inventory-pricing";

const FOLDS = 10;

const usd = (n: number | undefined) => (n ? `$${n.toFixed(2)}` : "none");

async function load() {
  const [market, { collections }, rarity] = await Promise.all([
    getJson<MarketEntry[]>("/market"),
    getJson<{ collections: PricingCollection[] }>(
      "/collections?originals=false&ids=false",
    ),
    getJson<{ slug: string; count: number }[]>("/collections/rarity"),
  ]);
  const floors = new Map<string, number>();
  for (const { slug, minPrice } of market) {
    if (minPrice) floors.set(slug, minPrice);
  }
  return {
    collections,
    floors,
    // The app reads real seller counts; guessed here, to save 550 requests.
    sellers: new Map(market.map((e) => [e.slug, guessSellers(e.count)])),
    copies: new Map(rarity.map((r) => [r.slug, r.count])),
  };
}
type Data = Awaited<ReturnType<typeof load>>;

/** Each way of pricing, from these floors only. */
function priceAll(data: Data, floors: Map<string, number>) {
  const { collections, copies } = data;
  const sellers = new Map(
    [...data.sellers].filter(([slug]) => floors.has(slug)),
  );
  const similar = fitExpectedPrices(collections, floors, copies, { sellers });
  return {
    similar,
    member: followMembers(collections, floors, copies, similar),
    flat: flatPrices(collections, floors, copies),
  };
}

type Row = { minted: number; cls: string; real: number; ours: number };

function backtest(data: Data) {
  const bySlug = new Map(data.collections.map((c) => [c.slug, c]));
  const slugs = [...data.floors.keys()].filter((s) => bySlug.has(s)).sort();
  // Spread out, so a drop's members aren't all hidden at once.
  const foldOf = new Map(slugs.map((s, i) => [s, (i * 7919) % FOLDS]));
  const rows: Row[] = [];
  for (let fold = 0; fold < FOLDS; fold++) {
    const shown = [...data.floors].filter(([s]) => foldOf.get(s) !== fold);
    const { member, flat } = priceAll(data, new Map(shown));
    for (const slug of slugs) {
      if (foldOf.get(slug) !== fold) continue;
      const ours = flat.get(slug) ?? member.get(slug);
      if (!ours) continue;
      rows.push({
        minted: data.copies.get(slug) ?? 0,
        cls: bySlug.get(slug)?.class ?? "",
        real: data.floors.get(slug) ?? 0,
        ours,
      });
    }
  }
  const groups: [string, (r: Row) => boolean][] = [
    ["Premier", (r) => r.cls === "Premier"],
    ["under 50 copies", (r) => r.minted < 50],
    ["50-99", (r) => r.minted >= 50 && r.minted < 100],
    ["100-249", (r) => r.minted >= 100 && r.minted < 250],
    ["250-999", (r) => r.minted >= 250 && r.minted < 1000],
    ["1000+", (r) => r.minted >= 1000],
  ];
  const sum = (list: number[]) => list.reduce((a, b) => a + b, 0);
  console.table(
    groups.map(([name, belongs]) => {
      const list = rows.filter(belongs);
      const off = list
        .map((r) => Math.exp(Math.abs(Math.log(r.ours / r.real))))
        .sort((a, b) => a - b);
      const at = (share: number) =>
        `${(off[Math.floor(share * (off.length - 1))] ?? 0).toFixed(2)}x`;
      const ratio = sum(list.map((r) => r.ours)) / sum(list.map((r) => r.real));
      return {
        objekts: name,
        tested: list.length,
        "typically off by": at(0.5),
        "worst tenth": at(0.9),
        "total, 1 = right": ratio.toFixed(2),
      };
    }),
  );
}

async function explain(data: Data, slug: string) {
  const c = data.collections.find((x) => x.slug === slug);
  if (!c) throw new Error(`objekt.top has no collection called ${slug}`);
  const copies = data.copies.get(slug);
  const floor = data.floors.get(slug);
  const prices = priceAll(data, data.floors);
  const expected = prices.member.get(slug);
  const flat = prices.flat.get(slug);
  const listings = floor ? await getListings(slug) : [];
  const priced = listings.filter((l) => l.priced);
  const sellers = new Set(priced.map((l) => l.seller)).size;
  const price = floor
    ? fairPrice({ floor, sellers, copies, expected })
    : (flat ?? expected ?? null);
  console.log(`${c.season} ${c.member} ${c.collectionNo}, ${c.class}`);
  console.log(`  copies minted     ${copies ?? "unknown"}`);
  console.log(`  floor             ${usd(floor)}`);
  if (floor) {
    const trust = Math.round(trustFor(sellers, copies) * 100);
    console.log(
      `  sellers           ${sellers}, so the floor counts ${trust}%`,
    );
  }
  console.log(`  similar objekts   ${usd(prices.similar.get(slug))}`);
  console.log(`  + member's others ${usd(expected)}`);
  console.log(`  flat              ${usd(flat)}`);
  console.log(`  PRICE             ${usd(price ?? undefined)}`);
  console.log(`  ${c.member}'s other ${c.class}s with a price:`);
  for (const o of data.collections) {
    const ask = data.floors.get(o.slug);
    if (o.slug === slug || !ask) continue;
    if (o.artist !== c.artist || o.member !== c.member) continue;
    if (o.class !== c.class) continue;
    const minted = data.copies.get(o.slug) ?? "?";
    console.log(
      `    ${o.season} ${o.collectionNo}: ${usd(ask)}, ${minted} copies`,
    );
  }
}

async function main() {
  const slug = process.argv[2];
  const data = await load();
  if (slug) await explain(data, slug);
  else backtest(data);
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
});
