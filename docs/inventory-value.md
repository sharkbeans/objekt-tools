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
| `src/lib/inventory-pricing.ts` | How a price is worked out: expected prices, the blend, past days. No I/O; tests beside it |
| `src/lib/inventory-value.ts` | Server side: market snapshot, seller counts, wallet valuation, price history, `priceCollections` |
| `src/lib/market-sellers.ts`, `market-sellers.server.ts` | Who sells what: reads objekt.top's sale lists every few hours |
| `src/lib/market-asks.ts`, `market-asks.server.ts` | Records what copies were asking and which likely sold |
| `src/lib/inventory-market-api.ts` | Requests to objekt.top |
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
  `count`, which includes listings with no price.
- `/collections`: maps our `collectionId` ("Divine02 HaYeon 306Z") to their
  slug, and gives artist, season, class and online/offline for peer groups.
- `/collections/rarity`: copies in existence per collection, for scarcity.
- `/market/{slug}/history?range=7d|30d|90d|all`: daily floor, median and
  listing count. Tracking began 2026-10-25.
- `/lists/{slug}/export`: a seller's whole sale list as CSV. All ~550 are read
  every 6 hours at most; see "Counting sellers".
- `/market/{slug}/listings`: the detail panel, finding new sale lists, and
  collections listed since the last scan (up to 50 per wallet valuation).
- `/lists/{slug}`: whether a list is still public, for the odd doubtful one.
- `/transfers/{address}`: a wallet's chart line, and where sold copies went.

  **The list we sent objekt.top's owner had `/listings` for the detail panel
  only, and neither `/lists` endpoint nor keeping a record of asks, so check they're fine with these before
  production.**
- `/market/{slug}/stats`: the detail panel only.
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

### Likely sales

Since nobody records sales, we record what we can see of them (from
2026-12-11; `market-asks.ts`, table `market_ask`). Each scan of the sale lists
(see "Counting sellers") saves what every copy was asking: one row per copy
per price, with when it appeared and ended. When an ask ends, the seller's
transfers (`/transfers/{address}`, up to 60 sellers a scan) say whether the
copy went to another wallet:

| `outcome` | Meaning |
|---|---|
| `sent` | Went to someone: **a likely sale at about that price** |
| `spun` | Put into Cosmo's spin |
| `removed` | Taken down, and still not sent 3 days later |
| `repriced` | The seller changed the price; a new row follows |
| null, ended | Not known yet: checked again after 3 days |

In production `/api/cron/refresh-market-sellers` keeps it going; elsewhere it
only runs while someone values wallets. Nothing uses it for prices yet. Before
anything does, mind that:

- It can't see haggling, swaps, gifts, or a seller's own second wallet. Copies
  sent back the other way, or many to one wallet at once, hint at those;
  transfers are public for good, so that can be worked out later.
- Only copies with a token and a price are followed: ~44,500 of ~97,500
  listings.
- If `ended_at` is long after `last_seen_at`, scans had a gap and the price may
  have changed unseen.

```sql
select slug, count(*), percentile_cont(0.5) within group (order by price_usd)
from market_ask where outcome = 'sent' group by slug order by 2 desc;
```

Tested on 42 copies sellers really sent: all found, with the right wallet.

## How a price is worked out

The big number is every transferable objekt with a price. Non-transferable
copies can't be sold, so they're left out; the page says how many.

A copy's price blends two things (`fairPrice`):

- **Its own lowest ask**, as far as it's trusted (`trustFor`, below).
- **Its expected price**, what similar objekts ask, for the rest.

| Copies minted | 1 seller | 2 | 3 | 4 | 5+ |
|---|---|---|---|---|---|
| Under 100 | 33% | 50% | 73% | 89% | 100% |
| 100–999 | 25% | 40% | 67% | 86% | 100% |
| 1,000+ | 5% | 10% | 42% | 72% | 100% |

It's the credibility formula insurers use, sellers ÷ (sellers + K). K comes
from how far one seller's ask above the expected price says the others ask
more too: about a quarter of the way for rarer objekts, almost none for common
ones. From 3 sellers it's raised to reach 100% at 5, where the price becomes
simply the lowest ask: lower trust there would only move totals 1–3%, and a
price everyone can see on objekt.top is easier to believe.

The blend is geometric (prices scale by multiples, not dollars). With under 3
sellers the ask is first clipped to 5× the expected price. The result is never
above the lowest ask, since nobody pays more than the cheapest copy. So a lone
$3,000 ask on a $1.50 objekt counts as $1.60–2.60.

Every copy counts on its own, at that full price: there's no discount for
owning many (decided 2026-12-11). Sellers with many copies of something don't
ask less for them, so any discount would be a guess.

Objekts nobody asks a price for count at their expected price, as low activity
and marked "~" (decided 2026-12-11; before, they were shown apart from the
total). Not counted: those with under 100 copies minted
(`RARE_COPIES`), which are "too rare to estimate". Of ~2,100 such collections
only ~310 have a price at all, and those few run from $20 to $600; they made
up 83% of one wallet's $38.8k estimate, which is $6.8k without them.

### Expected price

`fitExpectedPrices` fits log prices on every priced collection: scarcity band
(copies minted), class, season, online/offline, member and collection number,
additively, with medians (Tukey's median polish) so wild asks can't bend it.
A collection's vote counts once per seller naming a price, up to 5: a lone
ask is usually dearer than five sellers' lowest, so without this expected
prices ran ~13% high. A group needs 3+ priced collections to count, and all those whose only
seller is the same person share one vote, at their median. That's checked for
collections under 100 copies, where one person often sells a drop's every
member: one seller alone set 4 of Cream01 302Z's 5 prices, which put YooYeon's
at $312 instead of $60. It covers ~17,100 of ~17,400
collections and takes ~0.2s per snapshot.

What each part is for, by cross-validation on held-out collections
(2026-12-11):

- **Collection number** across members ("317Z"): predictions more than 2× off
  went from 8% to 2% on collections with 10+ listings.
- **Scarcity**: under 100 copies, predictions more than 5× off went from 16%
  to 3%. Cream01 302Z has ~40 copies of most members, asking $60–620, and 755
  of HaSeul's, asking $2. How high they really go is unclear (see the one-vote
  rule above), but they're a world apart from $2.
- **Member within a season and class**, from 250 copies up: the worst tenth
  went from 1.50× off to 1.44×. Rarer ones were no better for it.

### Counting sellers

`/market` counts listings, not sellers, and over half of all listings have no
price. Real sellers per collection would be 14,000 `/listings` requests. But
the whole market is ~550 people's sale lists, and `/lists/{slug}/export`
returns a whole one (`market-sellers.ts`):

1. Read every list known from last time.
2. Add up their objekts per collection (one on two lists counts once) and
   compare with `/market`'s counts. They match for 99.7% of collections.
3. For collections that come up short, ask `/listings` who sells them, read
   any list we didn't know, and repeat.

From nothing that's ~730 requests and 2 MB; afterwards ~550, at most every 6
hours, however many wallets are valued. It runs in the background 4 at a time,
gives up after 20 failures, and is kept in Redis
(`inventory-value:market-sellers:v2`) so restarts don't rescan. Only the very
first scan makes a page wait, up to 20s. Checked against live `/listings`: the
seller count was right for 150 of 150 collections.

A collection missing from the scan, most likely listed since, is looked up
where that changes the wallet's value (at most 50 per valuation). Otherwise
it's guessed from the listing count and has no rating (`unchecked`): 0% of the
value of all 8 wallets tried.

| Tier | Sellers naming a price | Counted |
|---|---|---|
| High activity (`liquid`) | 5+ | yes |
| Medium (`thin`) | 3–4 | yes |
| Low (`few`) | 1–2 | yes, mostly at the expected price |
| No rating (`unchecked`) | not looked up yet | yes |
| Low (`unpriced`) | listed, but no price set (QYOP, set-only) | at the expected price, unless too rare |
| Low (`unlisted`) | 0 | at the expected price, unless too rare |

### How well it does

Collections with 5+ sellers, keeping only k of them at random, against their
real lowest ask ("typical / worst tenth" is how many times off):

| | 1 seller | 2 sellers | 3 sellers |
|---|---|---|---|
| Lowest ask alone | 1.33× / 2.50× | 1.07× / 1.78× | 1.00× / 1.50× |
| The blend | 1.04× / 1.50× | 1.03× / 1.44× | 1.00× / 1.36× |

Always taking the lower of the ask and the expected price scored slightly
better still, but could never show that an objekt is really worth more than
its group. There are no sales to test against, only other asks.

### Where it's weak

- **One seller listing a whole drop** across members can raise its expected
  price, over 100 copies (under that, they get one vote).
- A premium objekt with 1–2 sellers is undervalued until more list it.

One undercutter setting the price looks like a weakness but isn't: of 130
sudden drops in a lowest ask, 76% were still there or lower two weeks later.

Tried, and no better: other groups in the fit (member × class or × scarcity,
finer scarcity bands), more rounds, other damping, adjusting for sellers who always ask high, a premium for low
serials (only #1 asks more, and 8 sellers is too few to say how much), and
leaving out copies that can't be sent.

The first version (December 2026) counted collections with 3+ listings at
their floor, capped at 20× similar ones. It failed because listings without a
price counted, so one ask could pass as 28.

## Price history

The wallet's value per day: each collection's price that day × copies owned
today. A past price is **today's price, moved by how far the floor has moved
since, as far as the sellers back it** (`pastPrice`): the ratio of the two
floors to the power of the trust (`trustFor`, on the thinner day's sellers),
clipped to 5× either way under 3 sellers. So one seller's $10 ask for an objekt
with 500 copies that became five sellers at $2.50 reads as $3.54 → $2.50, and an ask that only gains sellers
doesn't move. The rest of the way it moves with the market
(`marketMove`): the average move of the wallet's collections that day, by
trust. Lowest asks fell 10–14% in 30 days; without this, thinly sold objekts
hardly fell and the line started ~8% too low. On the largest wallet it makes
the 30-day drop 1.22×, and its collections with 5+ sellers, which don't use
it, fell 1.21×. "Biggest moves" leaves it out. This is an estimate: objekt.top records a day's floor, median
and listing count, so a day's sellers are guessed (`guessPastSellers`). Their
database also keeps a `pricedCount` per day that the API doesn't return;
asking for it would make this much better. A day with no record carries the last price forward;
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
after D + sent after D. Price rules are the same as `priceFloorUsd` (carry
forward, first price backfilled before a collection's first record). The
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

"Biggest moves" and the biggest drop and rise are one objekt's price change,
not times the copies owned: −$384 for 384 copies that went $3 → $2 read as one
objekt losing $384. Only for collections priced since the start of the range. Changes under 1% are
exchange rates and left out.

## Currency

Everything is worked out in USD; only what's
on screen is converted (`concepts/money.ts`). The picker saves to
localStorage; `?currency=KRW` wins over it and is how the share image gets it.
With neither, it guesses from the browser's time zone, then its language
region (`guessCurrency`), so there's no location prompt; anywhere else gets USD.
Rates are objekt.top's (Frankfurter, daily), the same ones behind its
`usdPrice`. The history chart uses today's rate for every day. The debug table
stays in USD.

## UI decisions

- **Page = Portfolio (concept A).** Headline value with a bar showing how much
  comes from 5+, 3–4 and 0–2 sellers; what's not counted and why; the value chart
  ("Your wallet" vs "Today's transferable objekts", 7D/30D/90D/All); info cards (objekts counted,
  duplicates' value, top-10 share, not counted); most valuable; biggest moves;
  value by member and season; a "Not counted" panel.
- **Binder (concept B) inside A, collapsed.** An "All objekts" section that
  opens into the collection grid with a price on every card, ×N for
  duplicates, and group subtotals. "See prices for all N collections" under
  Most valuable opens it, dearest objekt first. Cards have no colored border:
  the bars already say how sure the price is.
- **Lists go by single objekt**: most valuable, top 10 and biggest moves use one
  copy's price, never × copies owned. Totals still count every copy.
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
  request each), so on big wallets the line ends well below the headline. A
  line under it says so ("Top 300 collections only, 64% of the total"); a bulk
  history endpoint from objekt.top would fix it.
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
