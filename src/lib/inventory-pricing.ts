// How an objekt gets its price, with no I/O so it can be tested. The market
// (objekt.top) is asking prices only, and thin: most collections have 0-2
// sellers who name a price, and one of them can ask anything. So a price
// blends two things, weighted by how many sellers there are:
//
// - the collection's own lowest ask, and
// - what similar objekts ask: its *expected price*, fitted on every priced
//   collection (see fitExpectedPrices).
//
// The study behind the numbers here is in docs/inventory-value.md.

import { isReprint } from "@/lib/reprint";

/** Sellers naming a price at which the lowest ask is trusted outright. */
export const FULL_TRUST_SELLERS = 5;
/** Below this many sellers, an ask is clipped to CLIP × the expected price. */
const CLIP_BELOW_SELLERS = 3;
export const CLIP = 5;
/** Under this many copies minted, prices are another world; see scarcity. */
export const RARE_COPIES = 100;
/** Under this many, the member's others can say what it goes for. */
export const MEMBER_PRICED_COPIES = 250;
/** From this many, one nobody sells is worth its season and class's flat. */
export const COMMON_COPIES = 1000;

export type PricingCollection = {
  slug: string;
  /** Tells a reprint whose number looks like the original's. */
  collectionId?: string;
  /** Tells one that has the original's collectionId, too. */
  reprint?: boolean;
  artist: string;
  season: string;
  class: string;
  onOffline: string;
  member: string;
  collectionNo: string;
  /** When it came out, to tell which seasons are neighbours. */
  createdAt?: string;
};

const median = (values: number[]) => {
  const sorted = [...values].sort((a, b) => a - b);
  const mid = sorted.length >> 1;
  return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
};

/** The median when some values count more than others. */
function weightedMedian(values: readonly { value: number; weight: number }[]) {
  const sorted = [...values].sort((a, b) => a.value - b.value);
  const half = sorted.reduce((sum, v) => sum + v.weight, 0) / 2;
  let below = 0;
  for (let i = 0; i < sorted.length; i++) {
    below += sorted[i].weight;
    // Exactly half on each side: between the two, as for a plain median.
    if (below === half && i + 1 < sorted.length) {
      return (sorted[i].value + sorted[i + 1].value) / 2;
    }
    if (below >= half) return sorted[i].value;
  }
  return 0;
}

/**
 * Scarcity band from copies minted. Under 100 copies prices are another
 * world: Cream01 302Z asks $60-620 for the members with ~40 copies and $2
 * for HaSeul's 755.
 *
 * A physical one counts only scanned copies, of 100 or so printed: 19 against
 * a sibling's 20 is luck, so under 20 isn't a band of its own for those.
 */
function scarcity(copies: number | undefined, onOffline?: string): string {
  if (!copies) return "?";
  if (copies < 20 && onOffline !== "offline") return "0";
  if (copies < RARE_COPIES) return "1";
  if (copies < 250) return "2";
  if (copies < 1000) return "3";
  return "4";
}

/**
 * Classes everyone agrees are worth a lot, however many copies there are: a
 * Premier with 549 asks $80, like one with 110. They're only compared with
 * each other, and their numbers (401A, 402Z) count as one.
 */
const PRIZED_CLASSES = new Set(["Premier"]);
const isPrized = (c: PricingCollection) => PRIZED_CLASSES.has(c.class);
const PRIZED_BAND = "prized";

type Effect = {
  key: (c: PricingCollection, band: string) => string;
  /** Priced collections a group needs before it says anything. */
  min: number;
  /** Damps small groups: a group of n counts n / (n + damp). */
  damp: number;
};

/** The objekts most like this one, whoever the member: see EFFECTS. */
const similarKey = (c: PricingCollection, band: string) =>
  `${c.artist}|${c.season}|${c.class}|${c.onOffline}|${band}`;

// Coarse to fine. Each explains what's left over after all the others.
const EFFECTS: Effect[] = [
  { key: (c, b) => `${c.artist}|${b}`, min: 5, damp: 0 },
  { key: (c, b) => `${c.artist}|${c.class}|${b}`, min: 4, damp: 2 },
  { key: (c) => `${c.artist}|${c.season}|${c.class}`, min: 3, damp: 1 },
  {
    key: (c) => `${c.artist}|${c.season}|${c.class}|${c.onOffline}`,
    min: 3,
    damp: 2,
  },
  {
    key: similarKey,
    min: 3,
    damp: 2,
  },
  { key: (c) => `${c.artist}|${c.member}`, min: 3, damp: 3 },
  // The same drop across members ("317Z"). 3+, so that with medians no
  // single ask can set its own expected price.
  { key: (c) => `${c.artist}|${c.season}|${c.collectionNo}`, min: 3, damp: 2 },
  {
    key: (c, b) => `${c.artist}|${c.season}|${c.collectionNo}|${b}`,
    min: 3,
    damp: 1,
  },
  // A member dearer or cheaper in one season. Rare drops go their own way,
  // so each of those is alone in its group, which then says nothing.
  {
    key: (c, b) =>
      b === "3" || b === "4"
        ? `${c.artist}|${c.member}|${c.season}|${c.class}`
        : c.slug,
    min: 4,
    damp: 4,
  },
];
/** A collection with none of these (class or season groups) has no estimate. */
const ANCHORS = [1, 2, 3, 4];
const ROUNDS = 4;

/** A priced collection's say in a group. */
type Vote = {
  value: number;
  weight: number;
  /** Its seller, when all of theirs share one vote. */
  seller: string | undefined;
};

/** Votes with each sole seller's merged into one, at their median. */
function onePerSeller(list: readonly Vote[]): Vote[] {
  const votes: Vote[] = [];
  const bySeller = new Map<string, number[]>();
  for (const vote of list) {
    if (vote.seller === undefined) {
      votes.push(vote);
      continue;
    }
    const theirs = bySeller.get(vote.seller);
    if (theirs) theirs.push(vote.value);
    else bySeller.set(vote.seller, [vote.value]);
  }
  for (const [seller, theirs] of bySeller) {
    votes.push({ value: median(theirs), weight: 1, seller });
  }
  return votes;
}

/**
 * What each collection should ask, judging by the others: an additive model
 * of log prices (so multiplicative in dollars) on scarcity, class, season,
 * online/offline, member and collection number, fitted with medians so a few
 * wild asks can't bend it (Tukey's median polish). Covers collections nobody
 * sells, too. Left out: those whose class and season have no priced peers.
 *
 * A collection's vote in its groups counts once per seller naming a price
 * (`sellers`, by slug), up to FULL_TRUST_SELLERS: a lone ask is usually
 * dearer than five sellers' lowest. And all those with the same only seller
 * (`soleSellers`, by slug) share one vote. Rare drops are often one person's
 * asks for several members, which would otherwise back each other up.
 */
export function fitExpectedPrices(
  collections: readonly PricingCollection[],
  floors: ReadonlyMap<string, number>,
  copies: ReadonlyMap<string, number>,
  {
    sellers,
    soleSellers,
  }: {
    sellers?: ReadonlyMap<string, number>;
    soleSellers?: ReadonlyMap<string, string>;
  } = {},
): Map<string, number> {
  const rows = collections.map((c) => {
    const prized = isPrized(c);
    const band = prized
      ? PRIZED_BAND
      : scarcity(copies.get(c.slug), c.onOffline);
    const as = prized ? { ...c, collectionNo: "any", onOffline: "any" } : c;
    const floor = floors.get(c.slug);
    return {
      slug: c.slug,
      keys: EFFECTS.map((e) => e.key(as, band)),
      weight: Math.min(
        FULL_TRUST_SELLERS,
        Math.max(1, sellers?.get(c.slug) ?? 1),
      ),
      seller: soleSellers?.get(c.slug),
      log: floor !== undefined && floor > 0 ? Math.log(floor) : null,
    };
  });
  const priced = rows.filter((r) => r.log !== null);
  if (priced.length === 0) return new Map();
  const base = median(priced.map((r) => r.log as number));
  const effects = EFFECTS.map(() => new Map<string, number>());

  for (let round = 0; round < ROUNDS; round++) {
    EFFECTS.forEach((effect, i) => {
      const leftovers = new Map<string, Vote[]>();
      for (const row of priced) {
        let value = (row.log as number) - base;
        for (let j = 0; j < effects.length; j++) {
          if (j !== i) value -= effects[j].get(row.keys[j]) ?? 0;
        }
        const list = leftovers.get(row.keys[i]);
        const vote = { value, weight: row.weight, seller: row.seller };
        if (list) list.push(vote);
        else leftovers.set(row.keys[i], [vote]);
      }
      const next = new Map<string, number>();
      for (const [key, list] of leftovers) {
        const votes = onePerSeller(list);
        if (votes.length < effect.min) continue;
        next.set(
          key,
          (weightedMedian(votes) * votes.length) / (votes.length + effect.damp),
        );
      }
      effects[i] = next;
    });
  }

  const expected = new Map<string, number>();
  for (const row of rows) {
    if (!ANCHORS.some((i) => effects[i].has(row.keys[i]))) continue;
    let log = base;
    for (let i = 0; i < effects.length; i++) {
      log += effects[i].get(row.keys[i]) ?? 0;
    }
    expected.set(row.slug, Math.exp(log));
  }
  return expected;
}

/** How alike two objekts' copies minted must be to compare their prices. */
const SIMILAR_COPIES = 2.5;
/** Most that a member's other objekts can move an expected price. */
const MEMBER_CAP = 3;
/** With this many similar objekts priced, the member's others aren't needed. */
const SIMILAR_ENOUGH = 3;

/** Each artist's seasons, oldest first, by when their objekts came out. */
function seasonOrder(
  collections: readonly PricingCollection[],
): Map<string, number> {
  const dates = new Map<string, Map<string, number[]>>();
  for (const { artist, season, createdAt } of collections) {
    const date = createdAt ? Date.parse(createdAt) : Number.NaN;
    if (Number.isNaN(date)) continue;
    let seasons = dates.get(artist);
    if (!seasons) {
      seasons = new Map();
      dates.set(artist, seasons);
    }
    const list = seasons.get(season);
    if (list) list.push(date);
    else seasons.set(season, [date]);
  }
  const order = new Map<string, number>();
  for (const [artist, seasons] of dates) {
    [...seasons]
      .sort(([, a], [, b]) => median(a) - median(b))
      .forEach(([season], i) => {
        order.set(`${artist}|${season}`, i);
      });
  }
  return order;
}

/**
 * Expected prices, with Premiers following what the same member's others go
 * for: a popular member's is dearer than the rest. So do other rare objekts,
 * but only those with too few similar ones priced to go by, since a member's
 * others are often a single seller asking a lot.
 *
 * First the ones from the same season, else from the seasons either side,
 * which count half. They're compared by how far each is from its own
 * expected price, so a 60-copy objekt isn't priced like a 120-copy one.
 */
export function followMembers(
  collections: readonly PricingCollection[],
  floors: ReadonlyMap<string, number>,
  copies: ReadonlyMap<string, number>,
  expected: ReadonlyMap<string, number>,
  order: ReadonlyMap<string, number> = seasonOrder(collections),
): Map<string, number> {
  const key = (c: PricingCollection, season: number) =>
    `${c.artist}|${c.member}|${c.class}|${season}`;
  const place = (c: PricingCollection) => order.get(`${c.artist}|${c.season}`);
  // Priced ones by member, class and season: log of ask ÷ expected.
  const asked = new Map<string, { slug: string; off: number }[]>();
  for (const c of collections) {
    const floor = floors.get(c.slug);
    const usual = expected.get(c.slug);
    const season = place(c);
    if (!floor || !usual || season === undefined) continue;
    const entry = { slug: c.slug, off: Math.log(floor / usual) };
    const list = asked.get(key(c, season));
    if (list) list.push(entry);
    else asked.set(key(c, season), [entry]);
  }
  // How many of each group of similar objekts are priced.
  const similar = new Map<string, number>();
  const similarTo = (c: PricingCollection) =>
    similarKey(c, scarcity(copies.get(c.slug), c.onOffline));
  for (const c of collections) {
    if (!floors.get(c.slug)) continue;
    similar.set(similarTo(c), (similar.get(similarTo(c)) ?? 0) + 1);
  }
  const result = new Map(expected);
  const cap = Math.log(MEMBER_CAP);
  for (const c of collections) {
    const usual = expected.get(c.slug);
    const minted = copies.get(c.slug);
    const season = place(c);
    if (!usual || !minted || season === undefined) continue;
    if (!isPrized(c)) {
      if (minted >= MEMBER_PRICED_COPIES) continue;
      const own = floors.get(c.slug) ? 1 : 0;
      if ((similar.get(similarTo(c)) ?? 0) - own >= SIMILAR_ENOUGH) continue;
    }
    const others = (seasons: number[]) =>
      seasons.flatMap((at) =>
        (asked.get(key(c, at)) ?? []).flatMap(({ slug, off }) => {
          const alike = (copies.get(slug) ?? 0) / minted;
          return slug !== c.slug &&
            alike <= SIMILAR_COPIES &&
            alike >= 1 / SIMILAR_COPIES
            ? [off]
            : [];
        }),
      );
    const same = others([season]);
    const near = same.length > 0 ? [] : others([season - 1, season + 1]);
    const offs = same.length > 0 ? same : near;
    if (offs.length === 0) continue;
    const off = Math.min(cap, Math.max(-cap, median(offs)));
    const weight = same.length > 0 ? 1 : near.length / (near.length + 1);
    result.set(c.slug, usual * Math.exp(off * weight));
  }
  return result;
}

/** Priced objekts a season and class needs before it has a flat price. */
const FLAT_MIN = 3;
/** How far up from the cheapest it is: one stray ask doesn't set it. */
const FLAT_SHARE = 0.1;

/**
 * What a common objekt (COMMON_COPIES or more) sells for whatever it is: the
 * cheapest ones of its season and class. By slug, for those with a flat.
 */
export function flatPrices(
  collections: readonly PricingCollection[],
  floors: ReadonlyMap<string, number>,
  copies: ReadonlyMap<string, number>,
): Map<string, number> {
  const groups = new Map<string, { slugs: string[]; asks: number[] }>();
  for (const c of collections) {
    if ((copies.get(c.slug) ?? 0) < COMMON_COPIES || isPrized(c)) continue;
    const key = `${c.artist}|${c.season}|${c.class}`;
    let group = groups.get(key);
    if (!group) {
      group = { slugs: [], asks: [] };
      groups.set(key, group);
    }
    group.slugs.push(c.slug);
    const floor = floors.get(c.slug);
    if (floor) group.asks.push(floor);
  }
  const flat = new Map<string, number>();
  for (const { slugs, asks } of groups.values()) {
    if (asks.length < FLAT_MIN) continue;
    asks.sort((a, b) => a - b);
    const price = asks[Math.floor(asks.length * FLAT_SHARE)];
    for (const slug of slugs) flat.set(slug, price);
  }
  return flat;
}

/**
 * The three prices above for a whole market, with originals and reprints (RS)
 * worked out apart. They share a season, class, member and number but not a
 * price, so neither may be judged by what the other asks. Until enough
 * reprints are priced, a reprint has no expected price at all, rather than
 * the original's.
 */
export function marketPrices(
  collections: readonly PricingCollection[],
  floors: ReadonlyMap<string, number>,
  copies: ReadonlyMap<string, number>,
  by?: Parameters<typeof fitExpectedPrices>[3],
): {
  /** From fitExpectedPrices alone. */
  similar: Map<string, number>;
  /** The expected price: `similar`, after followMembers. */
  expected: Map<string, number>;
  flat: Map<string, number>;
} {
  const originals = collections.filter((c) => !isReprint(c));
  const reprints = collections.filter(isReprint);
  // Reprints came out long after their season, so they don't say when it was.
  const order = seasonOrder(originals);
  const [og, rs] = [originals, reprints].map((list) => {
    const similar = fitExpectedPrices(list, floors, copies, by);
    return {
      similar,
      expected: followMembers(list, floors, copies, similar, order),
      flat: flatPrices(list, floors, copies),
    };
  });
  return {
    similar: new Map([...og.similar, ...rs.similar]),
    expected: new Map([...og.expected, ...rs.expected]),
    flat: new Map([...og.flat, ...rs.flat]),
  };
}

/**
 * Sellers it takes to trust their lowest ask as much as the expected price.
 * The rarer an objekt, the more the real price differs from what's expected;
 * for a common one, a few sellers far off it are mostly just asking a lot.
 */
function sellersForHalfTrust(copies: number | undefined): number {
  const band = scarcity(copies);
  if (band === "4") return 19;
  if (band === "0" || band === "1") return 2;
  return 3;
}

/**
 * How far (0-1) a collection's own lowest ask is trusted over its expected
 * price, from the sellers naming a price and the copies minted. From three
 * sellers it's raised to reach 1 at FULL_TRUST_SELLERS, so that the price is
 * then simply the lowest ask.
 */
export function trustFor(sellers: number, copies: number | undefined): number {
  if (sellers <= 0) return 0;
  const trust = sellers / (sellers + sellersForHalfTrust(copies));
  const from = CLIP_BELOW_SELLERS - 1;
  const raised = (sellers - from) / (FULL_TRUST_SELLERS - from);
  return trust + (1 - trust) * Math.min(1, Math.max(0, raised));
}

/**
 * A copy's price: the lowest ask, pulled toward the expected price when few
 * sellers back it. Never above the lowest ask, since nobody pays more than
 * the cheapest copy on sale. Null when there's nothing to compare a thin ask
 * with.
 */
export function fairPrice({
  floor,
  sellers,
  copies,
  expected,
}: {
  floor: number;
  sellers: number;
  /** Copies minted. */
  copies: number | undefined;
  expected: number | undefined;
}): number | null {
  if (expected === undefined) {
    return sellers >= CLIP_BELOW_SELLERS ? floor : null;
  }
  const trust = trustFor(sellers, copies);
  const ask =
    sellers < CLIP_BELOW_SELLERS ? Math.min(floor, expected * CLIP) : floor;
  return Math.min(floor, ask ** trust * expected ** (1 - trust));
}

/**
 * Sellers naming a price, guessed from a listing count (which includes
 * listings with no price): the median of a 650-collection sample.
 */
export function guessSellers(listings: number): number {
  if (listings <= 0) return 0;
  if (listings <= 2) return 1;
  if (listings <= 4) return 2;
  if (listings <= 9) return 3;
  if (listings <= 19) return 5;
  return 6;
}

/**
 * The same for a past day, whose record also has the floor and median: when
 * they're equal it may have been a single ask, so it's guessed lower.
 */
export function guessPastSellers(day: {
  floorUsd: number;
  medianUsd: number;
  listingCount: number;
}): number {
  const { floorUsd, medianUsd, listingCount: n } = day;
  if (Math.abs(medianUsd - floorUsd) <= floorUsd * 1e-6) {
    return n <= 4 ? 1 : n <= 19 ? 2 : 4;
  }
  return Math.max(2, guessSellers(n));
}

/**
 * A copy's price on a past day: today's price, moved by how far the lowest
 * ask has moved since, as far as the thinner of the two days is trusted. One
 * seller's $10 ask that later became five sellers at $2.50 counts as a small
 * drop, and an unchanged ask gaining sellers counts as none at all. The rest
 * of the way it's moved with the market (`market`, see marketMove), though
 * not to above that day's lowest ask.
 */
export function pastPrice({
  priceNow,
  floorNow,
  sellersNow,
  floorThen,
  sellersThen,
  copies,
  market = 1,
}: {
  priceNow: number;
  floorNow: number;
  sellersNow: number;
  floorThen: number;
  sellersThen: number;
  copies: number | undefined;
  market?: number;
}): number {
  if (floorNow <= 0 || floorThen <= 0) return priceNow;
  const { ratio, trust } = pastMove({
    floorNow,
    sellersNow,
    floorThen,
    sellersThen,
    copies,
  });
  const alone = priceNow * ratio ** trust;
  return Math.min(alone * market ** (1 - trust), Math.max(alone, floorThen));
}

/** How a lowest ask compares with today's, and how far that's trusted. */
export function pastMove({
  floorNow,
  sellersNow,
  floorThen,
  sellersThen,
  copies,
}: {
  floorNow: number;
  sellersNow: number;
  floorThen: number;
  sellersThen: number;
  copies: number | undefined;
}): { ratio: number; trust: number } {
  const sellers = Math.min(sellersNow, sellersThen);
  let ratio = floorThen / floorNow;
  if (sellers < CLIP_BELOW_SELLERS) {
    ratio = Math.min(CLIP, Math.max(1 / CLIP, ratio));
  }
  return { ratio, trust: trustFor(sellers, copies) };
}

/** Fully trusted collections it takes to believe half their average move. */
const MARKET_DAMP = 3;

/**
 * How all of a wallet's prices compare with today's on a past day: the
 * average of its collections' moves, the more trusted ones counting more.
 */
export function marketMove(
  moves: readonly { ratio: number; trust: number }[],
): number {
  let sum = 0;
  let weight = 0;
  for (const { ratio, trust } of moves) {
    const clipped = Math.min(CLIP, Math.max(1 / CLIP, ratio));
    sum += trust * Math.log(clipped);
    weight += trust;
  }
  return Math.exp(sum / (weight + MARKET_DAMP));
}
