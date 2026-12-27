# Inventory value

What a Cosmo wallet is worth, priced from WTS listings on objekt.top. It's the
**Value** tab on a collector's page (`/@nick/value`).

This is the reference for how it works and how to change it. If you change how
prices work, update this file in the same commit, and the public page at
`/docs/inventory-value` (`src/app/docs/inventory-value/page.tsx`), which says most
of this for visitors.

**Contents**

1. [How an objekt gets its price](#1-how-an-objekt-gets-its-price)
2. [Worked examples](#2-worked-examples)
3. [Settings](#3-settings)
4. [How to change things](#4-how-to-change-things)
5. [How accurate it is](#5-how-accurate-it-is)
6. [Where the data comes from](#6-where-the-data-comes-from)
7. [The price chart](#7-the-price-chart)
8. [The page](#8-the-page)
9. [Where the code is](#9-where-the-code-is)
10. [Decisions](#10-decisions)
11. [Tried and rejected](#11-tried-and-rejected)
12. [Known issues](#12-known-issues)

**Words used here**

| Word | Meaning |
|---|---|
| Collection | One design, such as SeoYeon Binary02 402Z. A copy of it is an objekt |
| Floor | The cheapest WTS listing with a price |
| Minted | How many copies exist |
| Expected price | What an objekt should ask, judging by similar ones |
| Flat | The cheapest going price in a season and class |
| Rare / common | Under 250 minted / 1,000 or more minted |

---

## 1. How an objekt gets its price

Only transferable objekts are valued, since the rest can't be sold. Every copy
counts at full price, and a low serial adds nothing.

| The objekt has | Its price is | Where |
|---|---|---|
| A floor, 5+ sellers | The floor | `fairPrice` |
| A floor, 1–4 sellers | Between the floor and the expected price | `fairPrice` |
| No floor, Premier | The expected price, following the same member's others | `followMembers` |
| No floor, rare | The expected price. Follows the member only with under 3 similar ones to go by | `followMembers` |
| No floor, 250–999 minted | The expected price | `fitExpectedPrices` |
| No floor, common | The flat for its season and class | `flatPrices` |
| Nothing similar to go by | Not counted | |

A price that isn't from a listing shows with a "~" and the word "estimate".

### The expected price

A formula learns, from every collection with a floor, how much each of these
changes a price:

- **How rare it is:** under 20 minted, 20–99, 100–249, 250–999, 1,000+.
  Physical ones under 20 go with the 20–99s: only scanned copies count as
  minted, so 19 against a sibling's 20 is luck
- **Class and season**, and whether it's digital or physical
- **Member**, overall and in each season (the second from 250 minted up)
- **Number** across members: if every other member's 317Z asks $10, so should
  JooBin's

It then prices every collection from those, including ones nobody sells. Three
things keep a silly listing from bending it:

- It uses medians, not averages.
- A collection counts more the more sellers it has, up to 5. A lone seller
  usually asks more than five do.
- For collections under 100 minted, one person selling several members' copies
  of a drop counts once.

In code it's a median polish on log prices (`fitExpectedPrices`). What it was
found to be worth:

- **Number across members:** guesses more than 2× off fell from 8% to 2%.
- **Rarity:** under 100 minted, guesses more than 5× off fell from 16% to 3%.
- **One vote per seller:** one person set 4 of the 5 prices for Cream01 302Z,
  which put YooYeon's at $312 instead of $60.

### Reprints (RS)

A reprint shares its season, class, member and number with the original, but
not its price. So the two are worked out apart (`marketPrices`): the expected
price and the flat each come from originals only, or from reprints only, and the
chart's overall market move is split the same way. A cheap reprint can't pull an
original down, nor a dear original push a reprint up.

Until enough reprints have a floor, a reprint has no expected price. With under
3 sellers it then shows as not counted, rather than at the original's price.

**Telling them apart.** A reprint is minted into the original's own collection
under the next serials, and nothing Cosmo publishes marks it. So neither the
collection nor objekt.top can say; only the copy's token id can. Our Base
indexer decides each one as it's minted (table `reprint_decision`, by the rule
[Apollo](https://github.com/teamreflex/cosmo-web) found: a bought objekt comes
with COMO, a spun one doesn't and goes by what was spun).
`reprint-decisions.server.ts` reads it.

A wallet with both then has two rows for the collection, and `reprint-market.ts`
splits the market the same way:

- **Floor, listings and sellers** come from reading the sale lists, which name
  each copy. For a reprinted collection they're up to 6 hours old, not 30
  minutes. Until the first read after a collection is reprinted, originals keep
  the shared floor and reprints have none.
- **Minted:** reprints are counted in our indexer, and originals are
  objekt.top's count less those.
- **History** can't be split: from 2026-12-27 a day's floor is whichever was
  cheaper. Originals use the days before that and today's own floor, and
  reprints today's only, so a reprint is flat on the chart.
- **In code** a collection's reprints go by `editionKey(slug, true)`, its slug
  with "~rs" on the end.

An indexer without the table can't tell, so there every copy is priced as an
original, off the shared floor. That's so while reads fail over to the secondary
indexer, and until ours is updated. A copy minted minutes ago also counts as an
original until it's decided.

### Premiers

Premiers (PCO) are like CS:GO knives: always worth a lot, whatever the number
minted. SeoYeon's Atom02 401A has 549 copies and still asks $80, like ones with
110. So Premiers are only compared with other Premiers, 401 and 402 count as
the same number, and how many were minted is ignored.

Before this rule, that $80 Premier was valued at $6: the formula had only seen
ordinary objekts with 549 copies.

To treat another class this way, add it to `PRIZED_CLASSES`.

### Following the member

Members differ in popularity, and it shows most on Premiers. So a Premier's
expected price follows what that member's others of the same class ask.

**Other rare objekts go by similar ones first:** the same season, class, rarity
group and digital or physical, whoever the member. Only when fewer than 3 of
those have a floor (`SIMILAR_ENOUGH`) do they follow the member instead. A
member's others are often one seller asking a lot: SooMin's Binary01 321Z at
$350 made the 318Z $388, when similar ones put it at $129.

Where the member is followed, it goes by:

1. **Same member, same season.** SeoYeon Binary02 401 prices SeoYeon Binary02
   402. Counts in full.
2. **Same member, the seasons either side.** Atom02 and Cream02, if nothing in
   Binary02 has a price. Counts half when there's one, two thirds when there
   are two, since it's weaker evidence.
3. **Neither:** the expected price as it is, which for a Premier is what the
   season's other Premiers ask.

With several to go by, it takes their median. Two details:

- **Only ones about as rare are compared**, within 2.5× as many minted. Mayu's
  Ever01 401A asks $35 but has 641 copies, so it says nothing about her 402Z,
  which has about 60 and is worth around $120.
- **It compares each with its own expected price, rather than copying the
  price.** If SeoYeon's 401 asks 1.3× what's expected of a 401, her 402 is
  worth 1.3× what's expected of a 402. Copying prices straight across was off
  by 9× for Doubles, since a member's Doubles run from 40 copies to 10,000.

The member's others can't move it more than 3× either way. Seasons are put in order by
when their objekts came out, so a new season needs no changes.

### Common objekts: the flat

A common objekt nobody sells is worth the cheapest price going for its season
and class, whichever member or number. It's taken a tenth of the way up from
the bottom, so one stray $0.01 listing doesn't set it. With under 10 collections
to go by, that is the very cheapest; with under 3, there's no flat.

This only applies without a floor. With one, its own listings decide.

### Few sellers: how far the floor is trusted

A floor from one seller could be anything, so it's mixed with the expected
price (`trustFor`). This is how much the floor counts:

| Minted | 1 seller | 2 | 3 | 4 | 5+ |
|---|---|---|---|---|---|
| Under 100 | 33% | 50% | 73% | 89% | 100% |
| 100–999 | 25% | 40% | 67% | 86% | 100% |
| 1,000+ | 5% | 10% | 42% | 72% | 100% |

- **The price is never above the floor**, since nobody pays more than the
  cheapest listing.
- With 1–2 sellers, the floor is first cut to 5× the expected price.
- With no expected price, 3 sellers are needed, or it isn't counted.

The numbers are the credibility formula insurers use, sellers ÷ (sellers + K).
K comes from how often other sellers agree with the first: about a quarter of
the way for rarer objekts, almost never for common ones. From 3 sellers it's
raised to reach 100% at 5, where everyone can check the price on objekt.top.

---

## 2. Worked examples

Real ones from 2026-12-11. For any objekt:
`npm run inventory:check -- binary02-seoyeon-402z`

| Objekt | Minted | Floor | Sellers | Price | Why |
|---|---|---|---|---|---|
| JooBin Binary02 317Z | 603 | $3,000 | 1 | $2.25 | One silly listing. Others ask $1.50; the floor is cut to $7.50 and counts 25% |
| SeoYeon Atom02 401A | 549 | $80 | 1 | $78 | A Premier, and similar ones ask $77 |
| SeoYeon Binary02 402Z | 63 | none | 0 | ~$100 | What Binary02 Premiers ask. SeoYeon's one priced Premier is the 401A above, but 549 copies is too many to compare with 63 |
| SooMin Binary01 318Z | 19 | none | 0 | ~$129 | What digital Binary01 Doubles under 20 minted go for. SooMin's 321Z at $350 isn't used |
| SeoYeon Divine01 205Z | 1,867 | $2 | 8 | $2 | 5+ sellers, so the floor |
| Kaede Binary01 217A | 1,733 | none | 0 | ~$2.50 | Common, so the Binary01 Special flat |

---

## 3. Settings

### Prices: `src/lib/inventory-pricing.ts`

| Setting | Now | What it does |
|---|---|---|
| `FULL_TRUST_SELLERS` | 5 | Sellers at which the price is simply the floor |
| `CLIP` | 5 | With 1–2 sellers, the floor is cut to this many × expected |
| `SIMILAR_ENOUGH` | 3 | With this many similar ones priced, a rare objekt doesn't follow the member |
| `MEMBER_PRICED_COPIES` | 250 | From this many minted, never follow the member (Premiers do) |
| `SIMILAR_COPIES` | 2.5 | How alike two mint counts must be to compare |
| `MEMBER_CAP` | 3 | The most that following the member can move a price |
| `PRIZED_CLASSES` | Premier | Classes compared only with themselves |
| `COMMON_COPIES` | 1,000 | From this many minted, use the flat when there's no floor |
| `FLAT_SHARE` | 0.1 | How far up from the cheapest the flat is. 0 is the very cheapest, 0.5 the middle |
| `FLAT_MIN` | 3 | Collections with a floor needed for a flat |
| `RARE_COPIES` | 100 | Under this many minted, a sole seller gets one vote per drop |
| `sellersForHalfTrust` | 2 / 3 / 19 | K in the trust table: under 100 / 100–999 / 1,000+ minted. Higher trusts the floor less |
| `scarcity` | 20, 100, 250, 1,000 | Where the rarity groups split. Under 20 is digital only |
| `EFFECTS` | 9 rows | What the expected price learns from |
| `MARKET_DAMP` | 3 | Holds back the chart's market move in small wallets |

### Everything else

| Setting | Now | File | What it does |
|---|---|---|---|
| `SOLID_SELLERS`, `THIN_SELLERS` | 5, 3 | `inventory-value.ts` | Sellers for High and Medium activity |
| `CONFIDENCE` | | `components/inventory-value/derive.ts` | Names and colors of the activity groups |
| `SNAPSHOT_TTL_MS` | 30 min | `inventory-value.ts` | How long prices are kept |
| `WALLET_TTL_MS` | 10 min | `inventory-value.ts` | How long a valued wallet is kept |
| `TTL_MS` | 6 h | `market-sellers.server.ts` | How often sale lists are read |
| `HISTORY_LIMIT` | 300 | `components/inventory-value/shared.tsx` | Collections the chart covers |
| `LIMITS` | 10–90 a min | `inventory-value-rate-limit.ts` | Requests each visitor may make |

---

## 4. How to change things

**Always, for a price change:**

1. `npm run inventory:check` before, and keep the table.
2. Make the change.
3. `npm run inventory:check` again. Lower is better in the two "off by" columns;
   closer to 1 is better in the last.
4. `npm test`
5. Look at a few wallets, including a big one with everything from Premiers to
   bulk commons.
6. Update this file, and the public page at `/docs/inventory-value`.

| To… | Change |
|---|---|
| See why an objekt costs what it does | `npm run inventory:check -- <slug>` |
| Treat another class like Premiers | Add it to `PRIZED_CLASSES` |
| Make more objekts follow the member | Raise `SIMILAR_ENOUGH` (other rare ones) or `MEMBER_PRICED_COPIES` (more common ones) |
| Trust a neighbouring season more | The `weight` line in `followMembers` |
| Make the flat higher | Raise `FLAT_SHARE`. 0.5 is closest to real floors |
| Give the flat to fewer objekts | Raise `COMMON_COPIES` |
| Trust lone sellers more | Lower the numbers in `sellersForHalfTrust` |
| Rename an activity group | `CONFIDENCE` in `derive.ts`, and the labels in `SureBar` (`portfolio.tsx`) and `TierLegend` (`binder.tsx`) |
| Change who's in a group | `SOLID_SELLERS` and `THIN_SELLERS`. `FULL_TRUST_SELLERS` should match the first |

The page keeps a valued wallet for 10 minutes, so press Refresh to see a change.

**Running it locally:** the wallet's objekts come from the indexer
(`INDEXER_DATABASE_URL`). Nicknames need a working Cosmo token. After an indexer
failure the app skips it for 60 seconds. There are no dev pages any more.

---

## 5. How accurate it is

There are no sale prices anywhere, so this can only be checked against other
asking prices. Both checks are from 2026-12-11.

**Estimates**, by hiding each real floor and guessing it
(`npm run inventory:check`):

| | Tested | Typically off by | Worst tenth | Total (1 = right) |
|---|---|---|---|---|
| Premier | 33 | 1.13× | 1.33× | 1.01 |
| Under 50 minted | 90 | 1.42× | 2.87× | 0.76 |
| 50–99 | 231 | 1.25× | 2.57× | 0.95 |
| 100–249 | 1,274 | 1.19× | 1.94× | 0.88 |
| 250–999 | 4,401 | 1.09× | 1.66× | 0.78 |
| 1,000+ | 5,443 | 1.26× | 2.17× | 0.68 |

- **1,000+ is low on purpose.** The flat is the cheapest going price, not
  a typical one.
- **Under 50 minted is the weakest**, and tends low. Under 20 there are few
  listings to learn from at all.

**What the main settings change** in that table:

| Try | Group | Typical / worst tenth / total |
|---|---|---|
| As it is | 1,000+ | 1.26× / 2.17× / 0.68 |
| `FLAT_SHARE` 0 (the very cheapest) | 1,000+ | 1.87× / 3.34× / 0.51 |
| `FLAT_SHARE` 0.5 (the middle) | 1,000+ | 1.09× / 2.00× / 0.94 |
| No flat, just the expected price | 1,000+ | 1.09× / 1.68× / 0.93 |
| As it is | Under 50 | 1.42× / 2.87× / 0.76 |
| All rare ones follow the member | Under 50 | 1.32× / 3.62× / 0.78 |
| As it is | 50–99 | 1.25× / 2.57× / 0.95 |
| All rare ones follow the member | 50–99 | 1.22× / 2.36× / 1.00 |
| As it is | 100–249 | 1.19× / 1.94× / 0.88 |
| All rare ones follow the member | 100–249 | 1.19× / 1.77× / 0.92 |

Following the member for all rare ones guesses their listings a little better.
But this can't say if listings are inflated, as listings are what it's scored
on: whatever trusts a lone listing more does better here. For Premiers it hardly matters yet: only 33 have a
floor, so there's rarely another of the same member's to follow.

**Few sellers**, by taking collections with 5+ sellers and keeping only some:

| Typical / worst tenth | 1 seller | 2 | 3 |
|---|---|---|---|
| Just the floor | 1.33× / 2.50× | 1.07× / 1.78× | 1.00× / 1.50× |
| Our price | 1.04× / 1.50× | 1.03× / 1.44× | 1.00× / 1.36× |

**A sample wallet**, 36,138 transferable objekts of 5,499 collections:

| | Value |
|---|---|
| High activity | $37,133 |
| Medium activity | $27,280 |
| Low activity, with a floor | $27,983 |
| Low activity, estimates | $33,996 |
| **Total** | **$126,392** |
| Floor × copies, with no pricing rules | $299,905 |

$27,544 of the estimates is objekts under 100 minted, and $8,661 of it under 20. Before rare objekts counted, the total was $98,595.

**Where it's weak**

- People ask more than things sell for, so every number is likely a bit high.
- A rare objekt with one seller is undervalued if it really is that special.
- One seller listing a whole drop can raise its expected price, over 100 minted.
- Big stacks count at full price, though nobody could sell 384 copies at once.

---

## 6. Where the data comes from

Everything is from objekt.top's public API, `https://objekt.top/api/v1` (docs
at that URL, spec at `/spec.json`). The owner OK'd using it in December 2026.

| Endpoint | For | How often |
|---|---|---|
| `/market` | Every collection's floor, and how many listings | 30 min |
| `/collections` | Class, season, member, release date | 30 min |
| `/collections/rarity` | How many minted | 30 min |
| `/lists/{slug}/export` | A seller's whole sale list | All ~550, at most every 6 h |
| `/lists/{slug}` | Whether a list is still public | Rarely |
| `/market/{slug}/listings` | The pop-up, finding new sale lists | When needed; up to 50 per wallet |
| `/collections/{slug}/metadata` | Scanned copies and tradable %, in the pop-up | When opened |
| `/market/{slug}/stats` | The pop-up | When opened |
| `/market/{slug}/history` | The chart. Starts 2026-10-25 | Up to 300 per wallet, kept 30 min |
| `/transfers/{address}` | "Your wallet" line, where sold copies went | When needed |
| `/market/rates` | Currencies | 1 h |

> **Before production:** the list of endpoints we sent the owner had
> `/listings` for the pop-up only. It didn't have the two `/lists` endpoints,
> `/collections/{slug}/metadata`, `/market/rates`, reading other sellers'
> transfers, or keeping a record of asking prices. Check they're fine with
> these.

**What doesn't exist:**

- **Sale prices.** Transfers carry no price, and payment happens elsewhere.
- **Public bids.** objekt.top's want lists have no prices. Apollo (apollo.cafe)
  has trades with amounts, but not publicly.
- Discord `/match` reads prices from pasted messages but by design never stores
  them (plan 035).

### Counting sellers

objekt.top counts listings, not sellers, and over half have no price: JooBin
317Z's 28 listings were mostly one person's. Asking collection by collection
takes 14,000 requests, but the whole market is ~550 sale lists, so
`market-sellers.ts` reads those:

1. Read every list known from last time.
2. Add up their objekts per collection and compare with `/market`'s counts.
   They match for 99.7%.
3. Where some are missing, ask `/listings` who has them, read any new list, and
   repeat.

The first time takes ~730 requests, and ~550 after that, however many wallets
are valued. It runs in the background 4 at a time, gives up after 20 failures,
and is kept in Redis (`inventory-value:market-sellers:v2`). Only the very first
run makes a page wait, up to 20 seconds. Checked against live listings, it was
right for 150 of 150.

A collection missing from it, likely just listed, is looked up if it matters to
the wallet's value, and otherwise guessed.

### Likely sales

Since nobody records sales, we record what can be seen of them, from 2026-12-11
(`market-asks.ts`, table `market_ask`). **Nothing uses this for prices yet.**

Each read of the sale lists saves what every copy was asking, one row per copy
per price. When a listing goes, the seller's transfers say whether the copy was
sent to someone:

| `outcome` | Meaning |
|---|---|
| `sent` | Went to someone: **a likely sale at about that price** |
| `spun` | Put into Cosmo's spin |
| `removed` | Taken down, and still not sent 3 days later |
| `repriced` | The price changed; a new row follows |
| empty, but ended | Not known yet, checked again after 3 days |

In production a cron job (`/api/cron/refresh-market-sellers`) keeps it going.
Elsewhere it only runs while someone values a wallet.

```sql
select slug, count(*), percentile_cont(0.5) within group (order by price_usd)
from market_ask where outcome = 'sent' group by slug order by 2 desc;
```

Before using it for prices:

- It can't see haggling, swaps, gifts, or a seller's own second wallet.
- Only copies with a serial and a price are followed, about 44,500 of 97,500
  listings.
- If `ended_at` is long after `last_seen_at`, there was a gap, and the price may
  have changed unseen.

Tested on 42 copies that really were sent: it found all of them.

---

## 7. The price chart

| Line | Shows | Moves with |
|---|---|---|
| **Your wallet** (solid) | What the wallet held each day | Prices and trades |
| **Current collection** (dashed) | What it holds now, at each day's prices | Prices only |

The gap between them is trades.

**A past day's price** (`pastPrice`) is today's price, moved by:

- **how far its floor has moved since**, as far as that's trusted, using the
  table in section 1 for whichever day had fewer sellers;
- **how far the wallet's prices moved overall** (`marketMove`), for the rest.
  Floors fell 10–14% in 30 days, and without this, objekts with few sellers
  hardly fell.

objekt.top records a day's floor, median and number of listings but not its
sellers, so those are guessed (`guessPastSellers`). **Treat the chart as an
estimate.** Their database has a daily count of priced listings that the API
leaves out; asking for it would help a lot.

Other details:

- It covers the 300 most valuable collections with a floor. A note under it
  says so, and what share of the total that is.
- A day with no record uses the last price. Days before a collection's first
  record use the first.
- "Your wallet" replays transfers backwards from today. Up to 100 collections no
  longer held are priced too. If transfers can't be read that far back, only the
  other line shows.
- "Biggest moves" only counts collections priced from the range's first day, and
  leaves out changes under 1%, which are exchange rates.

---

## 8. The page

Top to bottom:

| Part | Shows |
|---|---|
| Headline | The total, and how much is from high, medium and low activity |
| Chart | Section 7 |
| Tiles | Objekts counted, duplicates, top 10, not counted |
| Most valuable, Biggest moves | One copy's price, never × copies owned |
| By member, By season | Totals |
| All objekts | Every collection with its price, searchable and filterable. Reprints are marked RS and have a card of their own, and with any owned there's an Edition filter |
| Not counted | Anything with nothing similar to go by |

**Activity groups**

| Group | Sellers with a price | In the code |
|---|---|---|
| High activity | 5+ | `liquid` |
| Medium activity | 3–4 | `thin` |
| Low activity | 0–2 | `few`, `unpriced`, `unlisted` |
| None shown | Not looked up yet | `unchecked` |

**Wording and style rules**

- Say **WTS listings** and **floor**. Not "selling", "for sale", "asks" or
  "lowest ask".
- Short labels. No sentences explaining how a number was worked out; that goes
  here and on `/docs/inventory-value`, which the tab links to as "How value
  works".
- No colored borders on cards. The bars already show the group.
- Sell is the main button in the pop-up, since people mostly look at their own.
- Green and red changes always have ▲ or ▼ too.

**Currency:** worked out in USD and converted for display (`money.ts`). The
choice is saved in the browser. Otherwise it's guessed from the time zone, then
the language. The chart uses today's rate for every day.

**Hiding a value.** Everyone's is public until they turn on **Hide from others**
on their Value tab, which takes signing in and linking their Cosmo account. Only
the value is hidden, so their Grids tab still shows.

- It's saved as `cosmo_account.hide_value`, so unlinking makes the value public
  again. The unlink dialog says so.
- The server enforces it (`value-privacy.server.ts`): others get a 403 for the
  wallet's value and for its chart.
- Signed-out and unlinked visitors see "Yours? Hide it", which leads to linking.
- Link previews never show a hidden value, even when its owner posts the link
  (`collection-embed.tsx`). Discord may keep one posted before it was hidden.

The choice doesn't hide anything on objekt.top, where the same objekts and
listings are public.

---

## 9. Where the code is

| Path | What |
|---|---|
| `src/lib/inventory-pricing.ts` | **How prices work.** No network, tests beside it |
| `src/lib/inventory-value.ts` | Values a wallet, builds the chart |
| `src/lib/market-sellers.ts`, `.server.ts` | Counting sellers |
| `src/lib/reprint-decisions.server.ts` | Which copies are reprints |
| `src/lib/reprint-market.ts` | Splits the market into originals and reprints |
| `src/lib/market-asks.ts`, `.server.ts` | Likely sales |
| `src/lib/inventory-market-api.ts` | Requests to objekt.top |
| `src/lib/inventory-value-rate-limit.ts` | Request limits |
| `src/app/api/inventory-value/` | `GET ?nickname=` values a wallet, `POST history`, `GET detail?slug=[&reprint=1]`, `GET rates`, `PUT privacy` hides your own value |
| `src/components/inventory-value/` | The page. `value-tab.tsx` → `portfolio.tsx` → `binder.tsx`, `collection-dialog.tsx` |
| `src/app/docs/inventory-value/page.tsx` | This doc for visitors, at `/docs/inventory-value` |
| `src/lib/collection-embed.tsx` | Link previews: `/@nick` shows value and progress, `/@nick/value` and `/@nick/grids` one each |
| `src/lib/value-privacy.server.ts` | Who may see a value |
| `scripts/inventory-prices.ts` | `npm run inventory:check` |

---

## 10. Decisions

As of 2026-12-11. Add a dated row when one changes.

| Decision | Why |
|---|---|
| Price by sellers, not listings | One person made most of JooBin 317Z's 28 listings |
| One undercutter can set the floor | Of 130 sudden drops, 76% were still there two weeks later |
| Every copy counts at full price | Sellers with many copies don't ask less, so a discount would be a guess |
| Lists show one copy's price | "−$384" for 384 copies read as one objekt losing $384 |
| Count objekts with no floor | The community agrees on most of their prices. They used to be shown apart |
| Count rare ones too | They were left out as unguessable, but estimates turned out fairly close. $28k of the sample wallet's $126k |
| Rare ones go by similar objekts before the member's own | A member's other rare objekt is often one inflated listing. SooMin Binary01 318Z read $388 and is now $129. Premiers still follow the member |
| Physical objekts have no under-20 group | SeoYeon Binary01 116A (19 scanned) read $197 and 111A (20) $17, though they're one series. That group's prices are nearly all digital Doubles at $150+ |
| Premiers apart | Their value doesn't follow how many are minted |
| Common ones at the flat | Nobody pays extra for serial #100 of 12,340 |
| Label the chart's 300 limit | Rather than scale the line up to the total |
| Values are public unless hidden | People come to look collectors up. Hiding takes a linked account, so nobody can hide someone else's |
| Reprints priced apart (2026-12-27) | They're another objekt with the same number. Better not counted for a few days than at the original's price |
| Reprints told apart by token (2026-12-28) | They share the original's collection, slug and floor |
| "Activity", not "volume" | Volume suggests sales, and we only see sellers |
| No "not checked" label | It covered most of the value. Reading sale lists fixed it |

---

## 11. Tried and rejected

Don't redo these without a new reason.

| Idea | Result |
|---|---|
| Floor × copies, nothing else | One $3,000 listing made a wallet worth thousands more |
| 3+ listings, capped at 20× similar (first version) | Listings with no price counted, so one seller passed as 28 |
| Copying a member's price straight across | Off by 9× for Doubles |
| Following the member at any rarity | No better from 250 minted up |
| More groups in the formula (member × class, member × rarity, finer rarity) | No better |
| Adjusting for sellers who always ask high | Barely helped |
| objekt.top's max serial estimate for physical objekts | Scans explain 41% of price differences within a season and class, this 15%, and almost nothing on top of scans |
| How many copies are transferable | The same as scans (41%). The percentage explains 1% |
| A premium for low serials | Only #1 asks more, and 8 sellers is too few to say how much |
| Leaving out copies that can't be sent | Changed 60 floors, by pennies |
| Scaling the trust table to 8 or 12 sellers | Moved totals 1–3%, for a price people can't check |

---

## 12. Known issues

- **The chart stops at 300 collections**, so on big wallets it ends well below
  the total. A bulk history endpoint from objekt.top would fix it.
- **The chart leaves out objekts with no floor**, as they have no history.
- **Ask objekt.top's owner** about the endpoints in section 6, and for the daily
  count of priced listings.
- **A reprinted collection's history stops being recorded** on 2026-12-27, for
  want of a split one. `market_ask` has each copy's asks, so it could be rebuilt
  from those.
- **objekt.top's own pages mix originals and reprints**, so their numbers differ
  from ours. If it starts telling them apart, use that instead.
- Likely sales need a few weeks of data before they can check prices.
