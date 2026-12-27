import type { Metadata } from "next";
import type { ReactNode } from "react";
import { ConfidenceBars } from "@/components/inventory-value/confidence-bars";
import { SLOT } from "@/components/inventory-value/derive";
import { LinesDiagram } from "@/components/inventory-value/lines-diagram";
import {
  COMMON_COPIES,
  FULL_TRUST_SELLERS,
  fairPrice,
  RARE_COPIES,
  trustFor,
} from "@/lib/inventory-pricing";
import type { ValueTier } from "@/lib/inventory-value";
import { sectionAbsoluteUrl } from "@/lib/sections";
import { DocPage, Ext, List, Section } from "../_components/doc";

// docs/inventory-value.md for visitors: the same rules and numbers, without
// the code. Keep the two in step.

const title = "How inventory value works | objekt.my";
const description =
  "How objekt.my works out what a Cosmo collection is worth, from WTS listings on objekt.top.";
const canonical = sectionAbsoluteUrl("/docs/inventory-value");

export const metadata: Metadata = {
  title,
  description,
  alternates: { canonical },
  // No openGraph here: setting it drops the site's preview image.
};

const CONTENTS = {
  summary: "In short",
  words: "Words used here",
  counts: "What counts",
  price: "How an objekt gets its price",
  sellers: "Counting sellers",
  expected: "The expected price",
  reprints: "Reprints",
  premiers: "Premiers",
  rare: "Other rare objekts",
  common: "Common objekts nobody sells",
  few: "When few people sell it",
  examples: "Examples",
  accuracy: "How accurate it is",
  weak: "Where it can be wrong",
  tried: "What we tried and dropped",
  chart: "The chart",
  tab: "The rest of the Value tab",
  data: "Where the data comes from",
  hiding: "Hiding your value",
} as const;

// The example in "When few people sell it", priced by the real formula.
const EXAMPLE = { floor: 40, expected: 20 };
const SELLERS = [1, 2, 3, 4, FULL_TRUST_SELLERS];
const common = COMMON_COPIES.toLocaleString("en-US");
const RARITIES = [
  { label: `Under ${RARE_COPIES}`, copies: RARE_COPIES - 1 },
  {
    label: `${RARE_COPIES}–${COMMON_COPIES - 1}`,
    copies: COMMON_COPIES - 1,
  },
  { label: `${common}+`, copies: COMMON_COPIES },
];

const examplePrice = (sellers: number, copies: number) =>
  fairPrice({ ...EXAMPLE, sellers, copies }) ?? 0;

// From docs/inventory-value.md, section 2.
const EXAMPLES = [
  {
    objekt: "JooBin Binary02 317Z",
    facts: "603 minted · floor $3,000 · 1 seller",
    price: "$2.25",
    why: "One listing far above the rest: other members’ 317Z go for about $1.50. The floor is first cut to $7.50, then counts 25%.",
  },
  {
    objekt: "SeoYeon Atom02 401A",
    facts: "549 minted · floor $80 · 1 seller",
    price: "$78",
    why: "A Premier, and similar ones go for $77, so the floor is believable.",
  },
  {
    objekt: "SeoYeon Binary02 402Z",
    facts: "63 minted · no sellers",
    price: "~$100",
    why: "What Binary02 Premiers go for. The 401A above isn’t used, since 549 copies is too many to compare with 63.",
  },
  {
    objekt: "SooMin Binary01 318Z",
    facts: "19 minted · no sellers",
    price: "~$129",
    why: "What digital Binary01 Doubles under 20 minted go for. SooMin’s own 321Z at $350 isn’t used.",
  },
  {
    objekt: "SeoYeon Divine01 205Z",
    facts: "1,867 minted · floor $2 · 8 sellers",
    price: "$2",
    why: "5 or more sellers, so it’s the floor.",
  },
  {
    objekt: "Kaede Binary01 217A",
    facts: "1,733 minted · no sellers",
    price: "~$2.50",
    why: "Common, so it’s the flat price for Binary01 Specials.",
  },
];

// From docs/inventory-value.md, section 5.
const ESTIMATES = [
  ["Premier", "33", "1.13×", "1.33×", "101%"],
  ["Under 50", "90", "1.42×", "2.87×", "76%"],
  ["50–99", "231", "1.25×", "2.57×", "95%"],
  ["100–249", "1,274", "1.19×", "1.94×", "88%"],
  ["250–999", "4,401", "1.09×", "1.66×", "78%"],
  ["1,000+", "5,443", "1.26×", "2.17×", "68%"],
];
const FEW_SELLERS = [
  ["1 seller", "1.33×", "1.04×", "2.50×", "1.50×"],
  ["2 sellers", "1.07×", "1.03×", "1.78×", "1.44×"],
  ["3 sellers", "1.00×", "1.00×", "1.50×", "1.36×"],
];

function Contained({
  id,
  children,
}: {
  id: keyof typeof CONTENTS;
  children: ReactNode;
}) {
  return (
    <Section id={id} title={CONTENTS[id]}>
      {children}
    </Section>
  );
}

function Link({
  to,
  children,
}: {
  to: keyof typeof CONTENTS;
  children: ReactNode;
}) {
  return (
    <a href={`#${to}`} className="underline underline-offset-4">
      {children}
    </a>
  );
}

/** A two-column list: what it is on the left, what that means on the right. */
function Rows({ children }: { children: ReactNode }) {
  return (
    <dl className="divide-y divide-border rounded-lg border border-border bg-card text-sm">
      {children}
    </dl>
  );
}

function Row({
  label,
  note,
  tier,
  children,
}: {
  label: string;
  note?: string;
  tier?: ValueTier;
  children: ReactNode;
}) {
  return (
    <div className="grid grid-cols-[8rem_minmax(0,1fr)] gap-x-3 px-4 py-3 sm:grid-cols-[11rem_minmax(0,1fr)]">
      <dt>
        <p className="flex items-baseline gap-2 font-semibold">
          {label}
          {tier && <ConfidenceBars tier={tier} />}
        </p>
        {note && <p className="text-xs text-muted-foreground">{note}</p>}
      </dt>
      <dd className="text-muted-foreground">{children}</dd>
    </div>
  );
}

function Table({
  head,
  rows,
}: {
  head: readonly string[];
  rows: readonly (readonly ReactNode[])[];
}) {
  return (
    <div className="overflow-x-auto rounded-lg border border-border bg-card px-4 py-2">
      <table className="w-full text-sm tabular-nums">
        <thead className="text-xs text-muted-foreground">
          <tr>
            {head.map((name, i) => (
              <th
                key={name}
                scope="col"
                className={`py-2 align-bottom font-normal ${i === 0 ? "text-left" : "pl-3 text-right"}`}
              >
                {name}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr key={String(row[0])} className="border-t border-border">
              {row.map((cell, i) =>
                i === 0 ? (
                  <th
                    key={head[i]}
                    scope="row"
                    className="py-2 text-left font-normal whitespace-nowrap"
                  >
                    {cell}
                  </th>
                ) : (
                  <td key={head[i]} className="py-2 pl-3 text-right">
                    {cell}
                  </td>
                ),
              )}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export default function InventoryValuePage() {
  return (
    <DocPage
      title="How inventory value works"
      lead={
        <>
          The Value tab estimates what a Cosmo collection is worth, using WTS
          listings on <Ext href="https://objekt.top">objekt.top</Ext>.
        </>
      }
      contents={CONTENTS}
    >
      <Contained id="summary">
        <List>
          <li>
            With {FULL_TRUST_SELLERS} or more sellers, an objekt is worth its
            floor: the cheapest WTS listing.
          </li>
          <li>
            With fewer, the floor is adjusted toward what similar objekts go
            for.
          </li>
          <li>With none, it&rsquo;s estimated from similar objekts.</li>
          <li>
            Only transferable objekts count, and every copy counts at full
            price.
          </li>
          <li>
            Nobody records what objekts really sell for, so values are probably
            a bit high.
          </li>
        </List>
      </Contained>

      <Contained id="words">
        <Rows>
          <Row label="Objekt design">
            One design, such as SeoYeon Binary02 402Z. The Value tab calls it a
            collection.
          </Row>
          <Row label="Floor">The cheapest WTS listing with a price.</Row>
          <Row label="Minted">
            How many copies exist. For physical objekts, how many have been
            scanned.
          </Row>
          <Row label="Expected price">
            What an objekt should go for, judging by similar ones.
          </Row>
          <Row label="Flat price">
            About the cheapest price going in a season and class.
          </Row>
          <Row label="Rare">Under 250 minted.</Row>
          <Row label="Common">{common} or more minted.</Row>
        </Rows>
      </Contained>

      <Contained id="counts">
        <List>
          <li>
            <b>Only transferable objekts count</b>, since the rest can&rsquo;t
            be sold.
          </li>
          <li>
            <b>Every copy counts at full price.</b> People with many copies
            don&rsquo;t list them for less, so any discount would be a guess.
          </li>
          <li>
            <b>A low serial adds nothing.</b> Only #1 gets listed for more, and
            too few are listed to say how much.
          </li>
          <li>
            <b>Objekts nobody sells count too.</b> They&rsquo;re estimated, and
            shown with a ~.
          </li>
          <li>
            <b>Some aren&rsquo;t counted:</b> those with nothing similar to
            compare them with, and fewer than 3 sellers.
          </li>
        </List>
      </Contained>

      <Contained id="price">
        <p>
          It depends on how many people sell it. The bars are the same ones the
          Value tab shows.
        </p>
        <Rows>
          <Row
            label={`${FULL_TRUST_SELLERS}+ sellers`}
            note="High activity"
            tier="liquid"
          >
            The floor
          </Row>
          <Row label="3–4 sellers" note="Medium activity" tier="thin">
            Between the floor and the <Link to="expected">expected price</Link>
          </Row>
          <Row label="1–2 sellers" note="Low activity" tier="few">
            The same, but <Link to="few">the floor counts less</Link>
          </Row>
          <Row label="No sellers" note="Low activity" tier="unlisted">
            <ul className="space-y-1">
              <li>
                <Link to="premiers">Premier</Link>: the expected price, adjusted
                for the member
              </li>
              <li>Under {common} minted: the expected price</li>
              <li>
                {common}+ minted: the <Link to="common">flat price</Link>
              </li>
            </ul>
          </Row>
        </Rows>
        <p>
          We say activity rather than volume because we can see sellers, but not
          sales.
        </p>
      </Contained>

      <Contained id="sellers">
        <List>
          <li>
            Only people who name a price count. Over half of listings on
            objekt.top have none.
          </li>
          <li>
            Someone listing many copies is one seller. Most of JooBin Binary02
            317Z&rsquo;s 28 listings were one person&rsquo;s.
          </li>
          <li>
            One cheap listing can set the floor. Of 130 sudden drops we looked
            at, 76% were still there two weeks later, so most are real.
          </li>
        </List>
      </Contained>

      <Contained id="expected">
        <p>
          We look at every objekt design that has a floor, and work out how much
          each of these changes a price:
        </p>
        <List>
          <li>
            <b>Rarity:</b> under 20 minted, 20–99, 100–249, 250–999, or {common}
            +. Physical objekts under 20 go with the 20–99s, since only scanned
            copies are known.
          </li>
          <li>
            <b>Class and season</b>, and whether it&rsquo;s physical or digital.
          </li>
          <li>
            <b>Member</b>, overall. From 250 minted, also in each season.
          </li>
          <li>
            <b>Number:</b> if every other member&rsquo;s 317Z goes for $10,
            JooBin&rsquo;s should too.
          </li>
        </List>
        <p>
          Together these give every objekt an expected price, including ones
          nobody sells. Three things stop an extreme listing from skewing it:
        </p>
        <List>
          <li>We use medians, not averages.</li>
          <li>
            Objekts with more sellers count more, up to {FULL_TRUST_SELLERS}.
          </li>
          <li>
            Under {RARE_COPIES} minted, someone who is the only seller of
            several members&rsquo; objekts from one drop counts once. One person
            set four of the five prices for Cream01 302Z, which put
            YooYeon&rsquo;s at $312 instead of $60.
          </li>
        </List>
        <p>
          Comparing numbers across members cut estimates more than 2× off from
          8% to 2%. For objekts under {RARE_COPIES} minted, using rarity cut
          those more than 5× off from 16% to 3%.
        </p>
      </Contained>

      <Contained id="reprints">
        <p>
          A Reprint Series (RS) objekt has the same season, member and number as
          the original, but it&rsquo;s priced on its own. Its estimates only
          come from other reprints, and an original&rsquo;s only from other
          originals, so neither changes what the other is worth.
        </p>
        <p>
          Cosmo doesn&rsquo;t mark reprints, and objekt.top lists them together
          with the originals. We tell them apart copy by copy, from how each was
          minted, and give each their own floor, sellers and number of copies.
          If you own both, they show as two cards, and reprints say RS. The
          method comes from <Ext href="https://apollo.cafe">Apollo</Ext>.
        </p>
        <p>
          Nobody recorded a separate price history, so on the chart reprints
          count at today&rsquo;s price.
        </p>
        <p>
          Until enough reprints are listed to compare, one with only a seller or
          two isn&rsquo;t counted. It never borrows the original&rsquo;s price.
        </p>
      </Contained>

      <Contained id="premiers">
        <p>
          Premiers are always worth a lot, however many are minted.
          SeoYeon&rsquo;s Atom02 401A has 549 copies and still goes for $80,
          like Premiers with 110. Compared with ordinary objekts, it came out at
          $6. So a Premier&rsquo;s expected price only comes from other
          Premiers, whatever their mint count, and 401 and 402 count as the same
          number.
        </p>
        <p>
          Popular members&rsquo; Premiers go for more, so a Premier also follows
          the same member&rsquo;s others:
        </p>
        <ol className="list-decimal space-y-1.5 pl-5 marker:text-muted-foreground">
          <li>
            <b>From the same season</b>, these count in full.
          </li>
          <li>
            <b>If there are none, from the seasons just before and after.</b>{" "}
            These count half if there&rsquo;s one, or two thirds if there are
            two.
          </li>
          <li>
            <b>If there are none of those either</b>, it&rsquo;s what the
            season&rsquo;s other Premiers go for.
          </li>
        </ol>
        <List>
          <li>
            If SeoYeon&rsquo;s 401 goes for 1.3× its expected price,
            SeoYeon&rsquo;s 402 is worth 1.3× its own. The price itself
            isn&rsquo;t copied.
          </li>
          <li>
            Only that member&rsquo;s Premiers with a similar mint count are
            used: one can&rsquo;t have more than 2.5× as many as the other.
          </li>
          <li>It can change a price by at most 3×, up or down.</li>
        </List>
      </Contained>

      <Contained id="rare">
        <p>
          Objekts under 250 minted go by the ones most like them, whoever the
          member: same season, class and rarity, and both physical or both
          digital.
        </p>
        <p>
          Only if fewer than 3 of those have a floor do they follow the member,
          the way Premiers do. A member&rsquo;s other rare objekts are often one
          seller&rsquo;s high price: SooMin&rsquo;s Binary01 321Z at $350 made
          the 318Z worth $388, when similar ones put it at $129.
        </p>
      </Contained>

      <Contained id="common">
        <p>
          Nobody pays extra for one common objekt over another, so with no floor
          these get the flat price: about the cheapest for their season and
          class, whatever the member or number.
        </p>
        <List>
          <li>
            It&rsquo;s taken a tenth of the way up from the very cheapest, so
            one stray $0.01 listing doesn&rsquo;t set it.
          </li>
          <li>
            If fewer than 3 in the season and class have a floor, they get their
            expected price instead.
          </li>
        </List>
      </Contained>

      <Contained id="few">
        <p>
          One seller can ask for anything, so the fewer there are, the less the
          floor counts. It counts for more on rare objekts, where sellers agree
          with each other more often. This is how much, and what an objekt would
          be worth with a ${EXAMPLE.floor} floor and a ${EXAMPLE.expected}{" "}
          expected price:
        </p>
        <div className="overflow-x-auto rounded-lg border border-border bg-card px-4 py-2">
          <table className="w-full text-sm tabular-nums">
            <thead className="text-xs text-muted-foreground">
              <tr className="sm:hidden">
                <td />
                <td
                  aria-hidden
                  colSpan={SELLERS.length}
                  className="pt-2 text-right"
                >
                  Sellers
                </td>
              </tr>
              <tr>
                <th scope="col" className="py-2 text-left font-normal">
                  Minted
                </th>
                {SELLERS.map((n) => (
                  <th
                    key={n}
                    scope="col"
                    className="py-2 pl-2 text-right font-normal"
                  >
                    {n === FULL_TRUST_SELLERS ? `${n}+` : n}{" "}
                    <span className="sr-only sm:not-sr-only">
                      {n === 1 ? "seller" : "sellers"}
                    </span>
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {RARITIES.map(({ label, copies }) => (
                <tr key={label} className="border-t border-border">
                  <th
                    scope="row"
                    className="py-2 text-left font-normal whitespace-nowrap"
                  >
                    {label}
                  </th>
                  {SELLERS.map((n) => (
                    <td key={n} className="py-2 pl-2 text-right">
                      <p className="font-semibold">
                        {Math.round(trustFor(n, copies) * 100)}%
                      </p>
                      <p className="text-xs text-muted-foreground">
                        ${Math.round(examplePrice(n, copies))}
                      </p>
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <List>
          <li>
            The price is never above the floor, since nobody pays more than the
            cheapest listing.
          </li>
          <li>
            With 1 or 2 sellers, the floor is first cut to 5× the expected price
            if it&rsquo;s higher.
          </li>
          <li>
            With nothing similar to compare with, it&rsquo;s the floor if there
            are 3 or more sellers, and otherwise isn&rsquo;t counted.
          </li>
        </List>
        <p>
          These follow the formula insurers use to decide how far to trust a
          small amount of data.
        </p>
      </Contained>

      <Contained id="examples">
        <p>Prices on December 11, 2026.</p>
        <ul className="divide-y divide-border rounded-lg border border-border bg-card text-sm">
          {EXAMPLES.map(({ objekt, facts, price, why }) => (
            <li key={objekt} className="space-y-1 px-4 py-3">
              <p className="flex items-baseline justify-between gap-3 font-semibold">
                <span>{objekt}</span>
                <span className="tabular-nums">{price}</span>
              </p>
              <p className="text-xs text-muted-foreground">{facts}</p>
              <p className="text-muted-foreground">{why}</p>
            </li>
          ))}
        </ul>
      </Contained>

      <Contained id="accuracy">
        <p>
          With no sale prices to check against, we can only compare with other
          listings. Both checks are from December 11, 2026. An estimate 1.5× off
          is half again too high, or a third too low.
        </p>
        <h3 className="font-semibold">Objekts nobody sells</h3>
        <p>
          We hid each real floor, then estimated it. The total is all the
          estimates together, as a share of the real floors.
        </p>
        <Table
          head={[
            "Minted",
            "Tested",
            "Half are within",
            "90% are within",
            "Total",
          ]}
          rows={ESTIMATES}
        />
        <p>
          Estimates lean low. For common objekts that&rsquo;s on purpose, since
          the flat price is about the cheapest one going. Under 50 minted is the
          least accurate.
        </p>
        <h3 className="font-semibold">Objekts few people sell</h3>
        <p>
          We took objekts with {FULL_TRUST_SELLERS} or more sellers, hid most of
          them, and compared the floor that was left, and our price, with the
          real floor.
        </p>
        <Table
          head={[
            "Left",
            "Half within, floor",
            "Half within, ours",
            "90% within, floor",
            "90% within, ours",
          ]}
          rows={FEW_SELLERS}
        />
      </Contained>

      <Contained id="weak">
        <List>
          <li>
            People list objekts for more than they sell for, so every value is
            probably a bit high.
          </li>
          <li>
            A rare objekt with one seller is undervalued if it really is that
            special.
          </li>
          <li>Under 20 minted, there are few listings to learn from.</li>
          <li>
            From {RARE_COPIES} minted, one person listing a whole drop for too
            much can raise its expected price.
          </li>
          <li>
            Hundreds of copies count at full price, though nobody could sell
            them all at once.
          </li>
        </List>
      </Contained>

      <Contained id="tried">
        <Rows>
          <Row label="Floor × copies">
            One $3,000 listing made a wallet worth thousands more.
          </Row>
          <Row label="Listings, not sellers">
            One person with many listings passed for 28 sellers.
          </Row>
          <Row label="Copying the member’s price">
            Off by 9× for Doubles, since one member&rsquo;s run from 40 copies
            to 10,000.
          </Row>
          <Row label="Waiting for 8 or 12 sellers">
            Before trusting the floor fully. Changed totals by 1–3%, for a price
            you couldn&rsquo;t check yourself on objekt.top.
          </Row>
          <Row label="Sellers who list high">
            Adjusting for them barely helped.
          </Row>
          <Row label="Transferable share">
            How many copies can be sent explains 1% of price differences within
            a season and class. For physical objekts, how many are scanned
            explains 41%.
          </Row>
        </Rows>
      </Contained>

      <Contained id="chart">
        <div className="max-w-sm rounded-lg border border-border bg-card p-4">
          <LinesDiagram wallet={SLOT[0]} collection={SLOT[1]} />
        </div>
        <List>
          <li>
            <b style={{ color: SLOT[0] }}>Your wallet</b> is what the wallet
            held each day, so it moves with prices and trades.
          </li>
          <li>
            <b style={{ color: SLOT[1] }}>Current collection</b> is what it
            holds now, at each day&rsquo;s prices. The gap between the lines is
            trades.
          </li>
        </List>
        <p>
          <b>Past prices are estimates.</b> A past day&rsquo;s price is
          today&rsquo;s, moved by how much the floor has changed since. With few
          sellers, it&rsquo;s moved partly by how the wallet&rsquo;s other
          prices changed. objekt.top doesn&rsquo;t record how many sellers there
          were on past days, so that&rsquo;s a guess.
        </p>
        <List>
          <li>
            It covers the 300 most valuable objekt designs with a floor, so it
            can be well below the total.
          </li>
          <li>Prices start on October 25, 2026.</li>
          <li>
            A day with no price uses the last one. Days before an objekt&rsquo;s
            first price use that.
          </li>
          <li>
            If trades can&rsquo;t be read that far back, only Current collection
            shows.
          </li>
        </List>
      </Contained>

      <Contained id="tab">
        <List>
          <li>
            <b>Most valuable</b> and <b>Biggest moves</b> show the price of one
            copy, however many you have.
          </li>
          <li>
            <b>Biggest moves</b> only has objekts with a price on the first day
            shown, and leaves out changes under 1%.
          </li>
          <li>
            <b>Currency:</b> prices are worked out in US dollars, then
            converted. The chart uses today&rsquo;s rate for every day.
          </li>
        </List>
      </Contained>

      <Contained id="data">
        <p>
          Prices, mint counts and trades come from{" "}
          <Ext href="https://objekt.top">objekt.top</Ext>. Sale prices
          aren&rsquo;t public anywhere: people pay each other privately, and
          transfers on Cosmo carry no price.
        </p>
        <Rows>
          <Row label="Prices">Updated about every 30 minutes</Row>
          <Row label="Number of sellers">Updated about every 6 hours</Row>
          <Row label="Your total">
            Kept for 10 minutes, unless you press Refresh
          </Row>
        </Rows>
      </Contained>

      <Contained id="hiding">
        <p>
          Everyone&rsquo;s value is public until they hide it. To hide yours,
          link your Cosmo account, then turn on <b>Hide from others</b> on your
          Value tab.
        </p>
        <List>
          <li>
            Others can&rsquo;t see your value or its chart, and neither shows in
            link previews. Discord may keep one posted before you hid it.
          </li>
          <li>Your grids and progress stay public.</li>
          <li>Unlinking your Cosmo account makes your value public again.</li>
          <li>Your objekts and listings on objekt.top stay public.</li>
        </List>
      </Contained>
    </DocPage>
  );
}
