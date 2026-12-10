# Inventory value

What a Cosmo wallet is worth, priced from objekt.top's public market
listings. Like the inventory value sites for Steam, but built so a single
seller can't inflate everyone's number.

**Status:** dev-only prototype. Every route 404s in production. Don't ship
it until objekt.top's owner explicitly OKs using their API for it. They have
asked which endpoints we use (list below), but haven't said yes yet. We also
asked whether it's on their own roadmap.

## Where things are

| Path | What |
|---|---|
| `src/lib/dev/inventory-value.ts` | Server side: market snapshot, wallet valuation, fair-value rules, price history |
| `src/app/api/dev/inventory-value/route.ts` | `GET ?nickname=`: values a wallet |
| `src/app/api/dev/inventory-value/history/route.ts` | `POST {range, items}`: the wallet's value per day |
| `src/app/api/dev/inventory-value/detail/route.ts` | `GET ?slug=`: one collection's stats, cheapest listings, 30d history |
| `src/app/dev/inventory-value/` | Debug table (`/dev/inventory-value`), every number visible |
| `src/app/dev/inventory-value/concepts/` | The UI concepts (`/dev/inventory-value/concepts?nick=…`) |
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

**"Same objekts" line.** It only includes counted collections that had a price
on the range's first day. Without it, value looks like it's growing when
it's really just more collections getting listed. Typical 30d result: the
inventory line +27%, the same-objekts line −18%. Keep this line in any
version.

"Biggest moves" uses the same rule: the change in price × copies owned, only
for collections priced since the start of the range.

## UI decisions

- **Page = Portfolio (concept A).** Headline value with a bar showing how much
  comes from 5+ vs 3–4 listings; what's not counted and why; the value chart
  (inventory vs same objekts, 7D/30D/90D/All); info cards (objekts counted,
  duplicates' value, top-10 share, not counted); most valuable; biggest moves;
  value by member and season; a "Not counted" panel.
- **Binder (concept B) inside A, collapsed.** An "All objekts" section that
  opens into the collection grid with a price on every card, ×N for
  duplicates, and group subtotals. "See prices for all N collections" under
  Most valuable opens it.
- **Embed = Share card (concept C)** at `og/route.tsx`: nickname, counted
  value, the same-objekts 30d sparkline and change, the member split, and the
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
