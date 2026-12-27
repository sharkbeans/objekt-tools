"use client";

import { ExternalLinkIcon } from "lucide-react";
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useState,
} from "react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from "@/components/ui/dialog";
import type {
  CollectionMarketDetail,
  ValuedCollection,
} from "@/lib/inventory-value";
import { editionKey, isReprint } from "@/lib/reprint";
import { cn } from "@/lib/utils";
import { ConfidenceBars } from "./confidence-bars";
import { useMoney } from "./currency";
import { SLOT, tierHint } from "./derive";
import { shortName, ValueLine } from "./shared";

/**
 * Click any objekt for what we know about it: your
 * copies and how they're priced, then objekt.top's stats, 30-day history
 * and cheapest listings, fetched when the dialog opens.
 */

const OpenContext = createContext<(c: ValuedCollection) => void>(() => {});

/** Opens the collection dialog for `c`. */
export const useOpenCollection = () => useContext(OpenContext);

export function CollectionDialogProvider({
  nickname,
  children,
}: {
  /** The wallet's Cosmo nickname: "Sell" opens its objekt.top profile. */
  nickname: string;
  children: React.ReactNode;
}) {
  const [current, setCurrent] = useState<ValuedCollection | null>(null);
  const [open, setOpen] = useState(false);
  const show = useCallback((c: ValuedCollection) => {
    setCurrent(c);
    setOpen(true);
  }, []);
  return (
    <OpenContext.Provider value={show}>
      {children}
      <Dialog open={open} onOpenChange={setOpen}>
        {/* Kept after closing so the exit animation has content. */}
        {current && (
          <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-2xl lg:max-w-5xl">
            <CollectionDetail c={current} nickname={nickname} />
          </DialogContent>
        )}
      </Dialog>
    </OpenContext.Provider>
  );
}

/**
 * objekt.top has no page per collection (its market opens objekts in a
 * drawer without changing the URL), so link to its market filtered down to
 * this one collection.
 */
function filters(c: ValuedCollection) {
  return new URLSearchParams({
    member: c.member,
    season: c.season,
    collection: c.collectionNo,
  });
}
const marketUrl = (c: ValuedCollection) =>
  `https://objekt.top/market?${filters(c)}`;
/** Your own copies on objekt.top, where you list them for sale. */
const profileUrl = (c: ValuedCollection, nickname: string) =>
  `https://objekt.top/@${encodeURIComponent(nickname)}?${filters(c)}`;
/** Trade posts holding this collection. */
const tradeUrl = (slug: string) =>
  `https://objekt.top/trade?${new URLSearchParams({ slug })}`;

/** Where the objekt came from, and each copy's history. */
const apolloUrl = (slug: string) =>
  `https://apollo.cafe/?${new URLSearchParams({ id: slug })}`;

const detailCache = new Map<string, Promise<CollectionMarketDetail>>();

function fetchDetail(slug: string, reprint: boolean) {
  const key = editionKey(slug, reprint);
  let promise = detailCache.get(key);
  if (!promise) {
    promise = fetch(
      `/api/inventory-value/detail?slug=${encodeURIComponent(slug)}${reprint ? "&reprint=1" : ""}`,
    ).then(async (response) => {
      const body = await response.json();
      if (!response.ok) throw new Error(body.error ?? response.statusText);
      return body as CollectionMarketDetail;
    });
    promise.catch(() => detailCache.delete(key));
    detailCache.set(key, promise);
  }
  return promise;
}

function useDetail(slug: string | null, reprint: boolean) {
  const key = slug && editionKey(slug, reprint);
  const [state, setState] = useState<{
    key: string | null;
    detail: CollectionMarketDetail | null;
    error: string | null;
  }>({ key: null, detail: null, error: null });
  useEffect(() => {
    if (!slug) return;
    let live = true;
    fetchDetail(slug, reprint).then(
      (detail) => live && setState({ key, detail, error: null }),
      (e: unknown) =>
        live &&
        setState({
          key,
          detail: null,
          error: e instanceof Error ? e.message : String(e),
        }),
    );
    return () => {
      live = false;
    };
  }, [key, slug, reprint]);
  return state.key === key ? state : { detail: null, error: null };
}

function CollectionDetail({
  c,
  nickname,
}: {
  c: ValuedCollection;
  nickname: string;
}) {
  const { format: usd } = useMoney();
  const { detail, error } = useDetail(c.slug, c.reprint);
  const serials = [...c.serials].sort((a, b) => a.serial - b.serial);
  const copies = detail?.copies?.total ?? c.copiesInExistence;

  const market = (part: MarketPart) =>
    !c.slug ? (
      part === "summary" && (
        <p className="text-sm text-muted-foreground">Not on objekt.top</p>
      )
    ) : error ? (
      part === "summary" && <p className="text-sm text-destructive">{error}</p>
    ) : !detail ? (
      part === "summary" ? (
        <div className="space-y-3">
          <div className="h-16 t-bone-pulse rounded-md bg-muted/50" />
          <div className="h-40 t-bone-pulse rounded-md bg-muted/50" />
        </div>
      ) : (
        <div className="h-72 t-bone-pulse rounded-lg bg-muted/50" />
      )
    ) : (
      <Market c={c} detail={detail} nickname={nickname} part={part} />
    );

  // Wide screens: the objekt and the market's numbers side by side, then the
  // order book across the bottom, so the whole dialog fits without scrolling.
  return (
    <div className="min-w-0 space-y-5">
      <div className="grid gap-5 lg:grid-cols-2 lg:gap-x-8">
        <div className="min-w-0 space-y-5">
          {/* Header */}
          <div className="flex gap-4">
            {/* biome-ignore lint/performance/noImgElement: dev-only, remote Cosmo images */}
            <img
              src={c.frontImage || c.thumbnailImage}
              alt={shortName(c)}
              className="aspect-[5.5/8.5] w-28 shrink-0 self-start rounded-[6px] object-cover sm:w-36"
            />
            <div className="min-w-0 flex-1 space-y-3">
              <div className="space-y-1 pr-6">
                <DialogTitle className="text-xl font-bold tracking-[-0.02em]">
                  {shortName(c)}
                </DialogTitle>
                <DialogDescription>
                  {c.artist} · {c.season} · {c.class} ·{" "}
                  {c.onOffline === "online" ? "Digital" : "Physical"}
                  {isReprint(c) && " · Reprint"}
                </DialogDescription>
                <p className="flex items-center gap-2 text-xs text-muted-foreground">
                  <ConfidenceBars tier={c.tier} withLabel />
                  {tierHint(c)}
                </p>
              </div>
              <dl className="flex flex-wrap gap-x-4 gap-y-2 text-sm sm:gap-x-6">
                <Fact
                  k={c.counted ? "Total value" : "Not counted"}
                  v={
                    c.counted
                      ? `${c.estimated ? "~" : ""}${usd(c.valueUsd)}`
                      : c.naiveValueUsd !== null
                        ? `floor ${usd(c.naiveValueUsd)}`
                        : "—"
                  }
                  strong
                />
                <Fact
                  k="Price each"
                  v={`${c.estimated ? "~" : ""}${usd(c.priceUsd)}`}
                  sub={
                    c.adjusted
                      ? `floor ${usd(c.floorUsd)}`
                      : c.estimated
                        ? "estimate"
                        : undefined
                  }
                />
                <Fact
                  k="You own"
                  v={`${c.owned} ${c.owned === 1 ? "copy" : "copies"}`}
                  sub="transferable"
                />
              </dl>
              {c.slug && (
                <dl className="flex flex-wrap gap-x-4 gap-y-2 text-sm sm:gap-x-6">
                  <Fact
                    k={c.onOffline === "online" ? "Copies" : "Scanned copies"}
                    v={copies?.toLocaleString() ?? "—"}
                  />
                  <Fact
                    k="Tradable"
                    v={
                      detail || error ? (
                        tradable(detail)
                      ) : (
                        <span className="inline-block h-3.5 w-20 t-bone-pulse rounded bg-muted/50" />
                      )
                    }
                  />
                </dl>
              )}
              {c.slug && (
                <Button asChild variant="outline" size="sm">
                  <a
                    href={apolloUrl(c.slug)}
                    target="_blank"
                    rel="noopener noreferrer"
                  >
                    View on Apollo
                    <ExternalLinkIcon />
                  </a>
                </Button>
              )}
            </div>
          </div>

          {/* Serials */}
          {serials.length > 0 && (
            <section className="space-y-2">
              <h3 className="text-sm font-semibold">Your serials</h3>
              <div className="flex max-h-24 flex-wrap gap-1.5 overflow-y-auto">
                {serials.map((s) => (
                  <span
                    key={`${s.serial}-${s.estimated}`}
                    title={s.estimated ? "Estimated serial" : undefined}
                    className="rounded-[4px] bg-muted px-1.5 py-0.5 font-mono text-xs tabular-nums"
                  >
                    {s.estimated ? "~" : ""}#{s.serial}
                  </span>
                ))}
              </div>
            </section>
          )}
        </div>
        <div className="min-w-0 space-y-5">{market("summary")}</div>
      </div>
      {market("book")}
    </div>
  );
}

/** "78.95% (15)": the share of copies that can be sent, and how many. */
function tradable(detail: CollectionMarketDetail | null) {
  if (!detail?.copies?.total) return "—";
  const { total, transferable } = detail.copies;
  const share = ((transferable / total) * 100).toFixed(2);
  return `${share}% (${transferable.toLocaleString()})`;
}

/** The market's numbers and chart, or its order book and listings. */
type MarketPart = "summary" | "book";

function Market({
  c,
  detail,
  nickname,
  part,
}: {
  c: ValuedCollection;
  detail: CollectionMarketDetail;
  nickname: string;
  part: MarketPart;
}) {
  const { format: usd, native, code } = useMoney();
  const { stats, history } = detail;
  const listed =
    c.copiesInExistence && c.copiesInExistence > 0
      ? stats.total / c.copiesInExistence
      : null;
  const first = history[0];
  const last = history.at(-1);
  const floorChange =
    first && last && first.floorUsd > 0
      ? last.floorUsd / first.floorUsd - 1
      : null;
  const listings = detail.listings.slice(0, 12);
  const mine = new Set(c.serials.map((s) => s.serial));
  const book = orderBook(detail, usd);
  const slug = c.slug ?? "";

  if (part === "summary") {
    return (
      <>
        <section className="space-y-2">
          <h3 className="text-sm font-semibold">Market on objekt.top</h3>
          <dl className="grid grid-cols-3 gap-x-4 gap-y-3 text-sm sm:grid-cols-6">
            <Fact k="Floor" v={usd(stats.floorPrice)} />
            <Fact k="Median" v={usd(stats.medianPrice)} />
            <Fact k="Highest" v={usd(stats.maxPrice)} />
            <Fact k="Listings" v={stats.total.toLocaleString()} />
            <Fact k="Sellers" v={stats.sellers.toLocaleString()} />
            <Fact
              k="Listed"
              v={listed === null ? "—" : `${(listed * 100).toFixed(1)}%`}
              sub="of copies"
            />
          </dl>
          {detail.split && (
            <p className="text-xs text-muted-foreground">
              {isReprint(c) ? "Reprints" : "Originals"} only. objekt.top lists
              originals and reprints together, so its own numbers differ.
            </p>
          )}
        </section>

        {history.length > 1 && (
          <section className="space-y-2">
            <div className="flex items-baseline justify-between gap-3">
              <h3 className="text-sm font-semibold">Last 30 days</h3>
              <p className="flex items-center gap-3 text-xs text-muted-foreground">
                <Key color={SLOT[0]} label="Floor" />
                <Key color={SLOT[1]} label="Median" dashed />
                {floorChange !== null && (
                  <span className="tabular-nums">
                    floor {floorChange >= 0 ? "+" : "−"}
                    {Math.abs(floorChange * 100).toFixed(0)}%
                  </span>
                )}
              </p>
            </div>
            <ValueLine
              height={160}
              dates={history.map((p) => p.date)}
              lines={[
                {
                  label: "Floor",
                  data: history.map((p) => p.floorUsd),
                  color: SLOT[0],
                },
                {
                  label: "Median",
                  data: history.map((p) => p.medianUsd),
                  color: SLOT[1],
                  dashed: true,
                },
              ]}
            />
          </section>
        )}
      </>
    );
  }
  return (
    <>
      {/* Panels share rows (subgrid), so both buttons sit on one line. */}
      <div className="grid gap-x-3 sm:grid-cols-2">
        {/* Buy: the sell side of the book, cheapest first */}
        <BookPanel
          title={
            stats.total === 0 ? (
              "No WTS listings"
            ) : (
              <>
                <b className="text-foreground">
                  {stats.total.toLocaleString()}
                </b>{" "}
                WTS listing{stats.total === 1 ? "" : "s"}
                {stats.floorPrice !== null && (
                  <>
                    {" "}
                    from{" "}
                    <b className="text-foreground">{usd(stats.floorPrice)}</b>
                  </>
                )}
              </>
            )
          }
          head={["Price", "Quantity"]}
          rows={book.rows.map((r) => [usd(r.price), r.qty.toLocaleString()])}
          tail={book.tail}
          empty={stats.total === 0 ? "" : "No price set"}
          action={
            <BookButton href={marketUrl(c)} variant="outline">
              Buy on objekt.top
            </BookButton>
          }
          footer={
            detail.tradePosts && detail.tradePosts.have > 0 ? (
              <a
                href={tradeUrl(slug)}
                target="_blank"
                rel="noopener noreferrer"
                className="hover:text-foreground hover:underline"
              >
                Offered in {detail.tradePosts.have} trade post
                {detail.tradePosts.have === 1 ? "" : "s"}
              </a>
            ) : null
          }
        />
        {/* Sell: no buy orders exist, so where a new listing would land */}
        <BookPanel
          title={
            detail.tradePosts ? (
              <>
                Wanted in{" "}
                <b className="text-foreground">
                  {detail.tradePosts.want.toLocaleString()}
                </b>{" "}
                trade post{detail.tradePosts.want === 1 ? "" : "s"}
              </>
            ) : (
              "Sell yours"
            )
          }
          head={["List at", "Cheaper listings"]}
          rows={book.rows.map((r) => [usd(r.price), r.ahead.toLocaleString()])}
          empty={stats.total === 0 ? "No competing listings" : "No prices yet"}
          action={
            // The main one: people are mostly looking at what they own.
            <BookButton href={profileUrl(c, nickname)}>
              Sell on objekt.top
            </BookButton>
          }
          footer={null}
        />
      </div>
      {listings.length > 0 && (
        <details className="group space-y-2">
          <summary className="cursor-pointer text-sm font-semibold select-none">
            WTS listings{" "}
            <span className="font-normal text-muted-foreground">
              {listings.length < stats.total && "cheapest "}
              {listings.length}
            </span>
          </summary>
          <table className="w-full text-sm">
            <thead className="text-left text-xs text-muted-foreground">
              <tr>
                <th className="py-1 font-normal">Price</th>
                <th className="py-1 font-normal">Serial</th>
                <th className="py-1 font-normal">Seller</th>
                <th className="py-1 text-right font-normal">Listed</th>
              </tr>
            </thead>
            <tbody>
              {listings.map((l, i) => (
                <tr
                  // biome-ignore lint/suspicious/noArrayIndexKey: listings have no stable id
                  key={i}
                  className="border-t border-border"
                  title={l.note ?? undefined}
                >
                  <td className="py-1.5 tabular-nums">
                    {l.isQyop || l.usdPrice === null ? (
                      <span className="text-muted-foreground">
                        {l.isQyop ? "Make an offer" : "—"}
                      </span>
                    ) : (
                      <>
                        {/* Asked in the shown currency: no round trip. */}
                        <span className="font-medium">
                          {l.currency === code && l.price !== null
                            ? native(l.price)
                            : usd(l.usdPrice)}
                        </span>
                        {l.currency && l.currency !== code && (
                          <span className="text-xs text-muted-foreground">
                            {" "}
                            {l.price?.toLocaleString()} {l.currency}
                          </span>
                        )}
                      </>
                    )}
                  </td>
                  <td
                    className={cn(
                      "py-1.5 font-mono text-xs tabular-nums",
                      l.serial !== null && mine.has(l.serial) && "font-bold",
                    )}
                  >
                    {l.serial === null ? "—" : `#${l.serial}`}
                    {l.serial !== null && mine.has(l.serial) && " (you)"}
                  </td>
                  <td className="max-w-32 truncate py-1.5">
                    {l.seller ?? "—"}
                  </td>
                  <td className="py-1.5 text-right text-xs text-muted-foreground tabular-nums">
                    {ago(l.createdAt)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </details>
      )}
    </>
  );
}

type Book = {
  /** The cheapest price levels, with how many list there and below. */
  rows: { price: number; qty: number; ahead: number }[];
  /** Everything past those levels, as one line. */
  tail: [string, string] | null;
};

const LEVELS = 5;

/** Listings grouped by price, like a market's order book. */
function orderBook(
  detail: CollectionMarketDetail,
  usd: (n: number) => string,
): Book {
  const priced = detail.listings
    .filter((l) => !l.isQyop && l.usdPrice !== null)
    .map((l) => l.usdPrice as number)
    .sort((a, b) => a - b);
  const levels: { price: number; qty: number; ahead: number }[] = [];
  let ahead = 0;
  for (const price of priced) {
    const last = levels.at(-1);
    if (last && Math.round(last.price * 100) === Math.round(price * 100)) {
      last.qty++;
    } else {
      levels.push({ price, qty: 1, ahead });
    }
    ahead++;
  }
  const rows = levels.slice(0, LEVELS);
  const shown = rows.reduce((n, r) => n + r.qty, 0);
  const rest = detail.stats.total - shown;
  if (rest <= 0) return { rows, tail: null };
  // Past the levels we fetched, prices are only known to be higher.
  const next = levels[LEVELS]?.price ?? priced.at(-1);
  const unpriced = detail.listings.length - priced.length;
  const label =
    next === undefined || rest === unpriced
      ? "No price set"
      : unpriced > 0
        ? `${usd(next)}+ or no price`
        : `${usd(next)} or more`;
  return { rows, tail: [label, rest.toLocaleString()] };
}

function BookPanel({
  title,
  head,
  rows,
  tail,
  empty,
  action,
  footer,
}: {
  title: React.ReactNode;
  head: [string, string];
  rows: [string, string][];
  tail?: [string, string] | null;
  empty?: string;
  action: React.ReactNode;
  footer?: React.ReactNode;
}) {
  return (
    <section className="row-span-4 mb-3 grid grid-rows-subgrid justify-items-center gap-y-3 rounded-lg border border-border bg-muted/20 p-4 sm:mb-0">
      <p className="text-center text-sm text-muted-foreground">{title}</p>
      {rows.length === 0 ? (
        <p className="self-center text-center text-xs text-muted-foreground">
          {empty ?? "—"}
        </p>
      ) : (
        <table className="w-full max-w-64 self-start border border-border text-center text-sm tabular-nums">
          <thead>
            <tr className="text-xs text-muted-foreground">
              <th className="px-2 py-1.5 font-semibold">{head[0]}</th>
              <th className="px-2 py-1.5 font-semibold">{head[1]}</th>
            </tr>
          </thead>
          <tbody>
            {rows.map(([a, b], i) => (
              <tr key={a} className={cn(i % 2 === 0 && "bg-muted/50")}>
                <td className="px-2 py-1">{a}</td>
                <td className="px-2 py-1">{b}</td>
              </tr>
            ))}
            {tail && (
              <tr className="text-xs text-muted-foreground">
                <td className="px-2 py-1.5">{tail[0]}</td>
                <td className="px-2 py-1.5">{tail[1]}</td>
              </tr>
            )}
          </tbody>
        </table>
      )}
      {action}
      <p className="text-center text-xs text-muted-foreground">{footer}</p>
    </section>
  );
}

function BookButton({
  href,
  variant = "default",
  children,
}: {
  href: string;
  variant?: "default" | "outline";
  children: React.ReactNode;
}) {
  return (
    <Button
      asChild
      variant={variant}
      className={cn(
        "w-full max-w-64",
        // Outline at full ink so it reads as a live action, not a disabled one.
        variant === "outline" &&
          "border-foreground/70 bg-transparent text-foreground hover:bg-foreground hover:text-background dark:border-foreground/70 dark:bg-transparent dark:hover:bg-foreground",
      )}
    >
      <a href={href} target="_blank" rel="noopener noreferrer">
        {children}
        <ExternalLinkIcon />
      </a>
    </Button>
  );
}

function Fact({
  k,
  v,
  sub,
  strong,
}: {
  k: string;
  v: React.ReactNode;
  sub?: string;
  strong?: boolean;
}) {
  return (
    <div className="min-w-0">
      <dt className="text-xs text-muted-foreground">{k}</dt>
      <dd
        className={cn(
          "truncate tabular-nums",
          strong ? "text-lg font-bold" : "font-semibold",
        )}
      >
        {v}
      </dd>
      {sub && <dd className="text-xs text-muted-foreground">{sub}</dd>}
    </div>
  );
}

function Key({
  color,
  label,
  dashed,
}: {
  color: string;
  label: string;
  dashed?: boolean;
}) {
  return (
    <span className="inline-flex items-center gap-1.5">
      <span
        aria-hidden
        className="w-3 border-t-2"
        style={{ borderColor: color, borderStyle: dashed ? "dashed" : "solid" }}
      />
      {label}
    </span>
  );
}

function ago(iso: string) {
  const days = Math.floor((Date.now() - new Date(iso).getTime()) / 86_400_000);
  if (Number.isNaN(days)) return "—";
  if (days < 1) return "today";
  if (days < 30) return `${days}d ago`;
  if (days < 365) return `${Math.floor(days / 30)}mo ago`;
  return `${Math.floor(days / 365)}y ago`;
}
