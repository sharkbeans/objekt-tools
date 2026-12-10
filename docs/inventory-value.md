# Inventory value

What a Cosmo wallet is worth, priced from objekt.top's public market
listings. Like the inventory value sites for Steam, but built so a single
seller can't inflate everyone's number.

**Status:** objekt.top's owner has OK'd using their API for this (December
2026). It ships as the **Value** tab on a collector's page (`/@nick`, the
default tab; it replaced the Objekts tab, and `?view=objekts` links open it),
and as the "Worth" chip on the home page's Grids panel. The concept pages
under `/dev/inventory-value` stay dev-only.

## Where things are

| Path | What |
|---|---|
| `src/lib/inventory-value.ts` | Server side: market snapshot, wallet valuation, fair-value rules, price history, `priceCollections` |
| `src/lib/inventory-value-rate-limit.ts` | Per-minute budgets for the API below |
| `src/app/api/inventory-value/route.ts` | `GET ?nickname=`: values a wallet |
| `src/app/api/inventory-value/history/route.ts` | `POST {range, items}`: the wallet's value per day |
| `src/app/api/inventory-value/detail/route.ts` | `GET ?slug=`: one collection's stats, cheapest listings, 30d history |
| `src/app/api/inventory-value/rates/route.ts` | `GET`: USD value of each currency |
| `src/components/inventory-value/` | The UI: `value-tab.tsx` (the collection page's tab), `portfolio.tsx` (concept A, with the binder inside), skeleton and placeholders |
| `src/app/dev/inventory-value/` | Debug table (`/dev/inventory-value`), every number visible |
| `src/app/dev/inventory-value/concepts/` | The concepts side by side (`/dev/inventory-value/concepts?nick=…`), incl. C, the share card |
| `src/app/dev/inventory-value/og/route.tsx` | The share card as a 1200×630 link-preview image (`?nick=…`) |

Adds `chart.js` and `react-chartjs-2`.

## Data

### objekt.top endpoints used

Base: `https://objekt.top/api/v1` (docs at that URL, spec at `/spec.json`).

- `/market`: every collection's lowest price (`minPrice`, USD) and listing
  `count`. The headline comes from this one call.
- `/collections`: maps our `collectionId` ("Divine02 HaYeon 306Z") to their
  slug, and gives artist, season, class and online/offline for peer groups.
- `/collections/rarity`: copies in existence per collection.
- `/market/{slug}/history?range=7d|30d|90d|all`: daily floor, median and
  listing count. Tracking began 2026-10-25.
- `/market/{slug}/stats`, `/market/{slug}/listings`: the detail panel only.
- `/market/rates`: USD value of one unit of each currency, cached 1 hour. Not
  in the endpoint list we sent objekt.top's owner.

The `/market`, `/collections` and `/collections/rarity` snapshot is cached for
30 minutes. Each collection's history is cached for 30 minutes too.

### What doesn't exist

- **No sale prices anywhere.** Cosmo transfers carry no price; payment
  happens off-chain. Every number here is an **asking price** from
  "Discoverable" Sale lists.
- **No public bids.** objekt.top's want lists have no prices. Apollo
  (apollo.cafe) has completed trades with amounts and buy listings, but they
  aren't public: staff-only or internal server functions. Its public price
  stats are per collection and much thinner than objekt.top's. We skipped
  Apollo for now.
- Discord `/match` parses ask and bid prices from pasted messages, but by
  design never stores third-party message content (plan 035), so it can't
  feed a price history.

## Fair value rules

The big number on the page and in the embed is the **counted value**:

1. **Only transferable objekts.** Non-transferable copies can't be sold, so
   they're left out entirely. The page says how many.
2. **3+ listings or it isn't counted.** Collections with 1–2 listings still
   show their asking price under "Not counted", but they never go into the
   total. One person listing the only copy for $100k can't move anyone's
   value. (Real case: a Zero-class objekt had one priced listing, a serial #1
   at $200,000, plus one set-only listing with no price. That added $200k to
   a wallet holding serial #88.)
3. **Peer ceiling.** Even with 3+ listings, a price is held to at most
   **20×** the median floor of similar collections with 5+ listings. Similar
   means the same artist, season, class and online/offline; if that group has
   fewer than 3, drop online/offline, then season. About 120 of the ~8,900
   collections with 3+ listings hit the ceiling.
4. **Value = price × copies owned**, price being the lowest ask after the
   ceiling.

Tiers, shown as signal bars:

| Tier | Listings | Counted |
|---|---|---|
| Solid (`liquid`) | 5+ | yes |
| Thin (`thin`) | 3–4 | yes |
| Not counted (`few`) | 1–2 | no, shown as "asks $X" |
| No price (`unpriced`) | listed, but no price set (QYOP, set-only) | no |
| Not listed (`unlisted`) | 0 | no |

Constants: `MIN_COUNTED_LISTINGS = 3`, `SOLID_LISTINGS = 5`,
`PEER_CAP_MULTIPLE = 20`, `MIN_PEERS = 3`.

Effect on two real wallets: a large one (~41k objekts) went from $306,779 at
raw floors to $94,289 counted ($212k was asking prices on 1–2 listings). A
small one (~800 objekts) went from $1,838 to $1,537.

`/market`'s `count` includes listings without a price, so "3+ listings" can
still mean only 1 priced listing. The peer ceiling covers that case. Getting
the priced count needs one `/listings` call per collection, which is too many.

## Price history

The wallet's value per day: each collection's daily floor (ceiling applied) ×
copies owned today. A day with no record carries the last price forward;
days before a collection's first record count nothing.

**Two lines, named for what they answer.** "Your wallet" (solid): what the
wallet held each day, at that day's prices. "Today's transferable objekts" (dashed): the
objekts held now, as if held all along (`priceFloorUsd`). The gap between
them is trades. The first version had two lines called "Inventory value" and
"Same objekts" that nobody could tell apart; the names and the ⓘ (same text
next to the change rows and the legend) are what make this pair readable.
Each line has its own change row under the headline, with its legend swatch.

**"Your wallet"** (`held.floorUsd`) follows the wallet's transfers. With only
the other line, readers took a dip to mean "I sent objekts away".
Replaying transfers: copies at the end of day D = today's copies − received
after D + sent after D. Price rules are the same as `priceFloorUsd` (ceiling,
carry forward, first price backfilled before a collection's first record),
and only collections with 3+ listings today count, like the headline. The
tooltip shows objekts held that day.

- **Transfers** come from objekt.top's `/transfers/{address}` (150 a page,
  newest first; it already lists Abstract history under the Base address and
  has no remint spike on 2026-12-07). Cached per address for 5 min; a refresh
  reads only until it reaches a transfer it already has. At most 10 pages per
  read, so a busy wallet's "All" falls back.
- **Only objekts transferable today** are replayed, matching the headline.
- **Collections only held in the past** need their own price history: up to
  100 more history requests (cached 30 min).
- **Fallback:** if transfers can't be read back to the range's start, `held`
  is null and the page shows only the "Today's transferable objekts" line.
- The share card and `og` image still use `priceFloorUsd`.

"Biggest moves" stays price-only: the change in price × copies owned today, only
for collections priced since the start of the range.

## Currency

Everything is worked out in USD (tiers and the ceiling included); only what's
on screen is converted (`concepts/money.ts`). The picker saves to
localStorage; `?currency=KRW` wins over it and is how the share image gets it.
With neither, it guesses from the browser's time zone, then its language
region (`guessCurrency`), so there's no location prompt; anywhere else gets USD.
Rates are objekt.top's (Frankfurter, daily), the same ones behind its
`usdPrice`. The history chart uses today's rate for every day. The debug table
stays in USD.

## UI decisions

- **Page = Portfolio (concept A).** Headline value with a bar showing how much
  comes from 5+ vs 3–4 listings; what's not counted and why; the value chart
  ("Your wallet" vs "Today's transferable objekts", 7D/30D/90D/All); info cards (objekts counted,
  duplicates' value, top-10 share, not counted); most valuable; biggest moves;
  value by member and season; a "Not counted" panel.
- **Binder (concept B) inside A, collapsed.** An "All objekts" section that
  opens into the collection grid with a price on every card, ×N for
  duplicates, and group subtotals. "See prices for all N collections" under
  Most valuable opens it.
- **Embed = Share card (concept C)** at `og/route.tsx`: nickname, counted
  value, the 30d price sparkline and change, the member split, and the
  **priciest** counted objekts (by price per copy; ranking by total value just
  showed bulk duplicates on big wallets). It always returns an image, a plain
  name card on errors, because Discord caches a failed fetch. If history takes
  over 6s, it goes out without the sparkline. The concepts page sets it as
  `og:image`.
- Colors: dark steps of the dataviz reference palette; up/down in the status
  green and red with ▲/▼, never color alone. Follows objekt.my's own style;
  don't copy objekt.top's look (features only).

## Known issues / open questions

- **The chart only covers the top 300 collections by value** (one history
  request each). On big wallets the line ends well below the headline (e.g.
  ~$60k vs $94k). Options: label it, or ask objekt.top for a bulk history
  endpoint.
- **Duplicates at the floor.** A wallet with 207 copies at a $4.50 floor
  across 4 listings is counted at $932. The market couldn't absorb that many
  at that price; on the large wallet, duplicates were $79.6k of $94k. A
  market-depth discount is possible but makes the number harder to explain.
  Not decided.
- Production: a real route (probably a third tab next to Objekts and
  Grids & Progress on the collection page), production caching, and a polite
  request budget toward objekt.top.
- Apollo and buy-order prices: skipped (see "What doesn't exist").

## Running it locally

Needs the indexer (`INDEXER_DATABASE_URL`) for the wallet's objekts and a
working Cosmo token for nickname lookups. After an indexer failure the app
skips the indexer for 60 seconds, so wait that out after fixing a
connection. Then open
`/dev/inventory-value/concepts?nick=<cosmo nickname>`.
