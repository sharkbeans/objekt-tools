"use client";

import { Fragment, useMemo, useState } from "react";
import { SERIES, ValueChart } from "@/components/inventory-value/value-chart";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import type {
  CollectionMarketDetail,
  InventoryValueResponse,
  ValuedCollection,
  ValueTier,
} from "@/lib/inventory-value";

const TIERS: { tier: ValueTier; label: string; hint: string }[] = [
  { tier: "liquid", label: "Liquid", hint: "5+ sellers naming a price" },
  { tier: "thin", label: "Thin", hint: "3-4 sellers" },
  { tier: "few", label: "Few", hint: "1-2 sellers" },
  {
    tier: "unchecked",
    label: "Unchecked",
    hint: "has an ask; its sellers weren't looked up",
  },
  { tier: "unpriced", label: "Unpriced", hint: "listed, but QYOP / no price" },
  { tier: "unlisted", label: "Unlisted", hint: "nobody is selling it" },
];

/** Same hue as the tier's series in the chart; the label stays in text ink. */
function TierBadge({ tier, label }: { tier: ValueTier; label?: string }) {
  const color =
    tier === "unpriced" || tier === "unlisted" ? "#6b6b6b" : SERIES[tier];
  return (
    <span className="inline-flex items-center gap-1.5 rounded bg-muted px-1.5 py-0.5 text-xs">
      <span
        aria-hidden
        className="size-2 rounded-sm"
        style={{ backgroundColor: color }}
      />
      {label ?? tier}
    </span>
  );
}

const PAGE_SIZE = 50;

type SortKey = "value" | "floor" | "listings" | "owned" | "supply" | "name";

const usd = (n: number | null | undefined) =>
  n === null || n === undefined
    ? "—"
    : n.toLocaleString(undefined, {
        style: "currency",
        currency: "USD",
        maximumFractionDigits: n < 10 ? 2 : 0,
      });

export function InventoryValueDebug() {
  const [nickname, setNickname] = useState("");
  const [data, setData] = useState<InventoryValueResponse | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [tiers, setTiers] = useState<Set<ValueTier>>(
    () => new Set(TIERS.map((t) => t.tier)),
  );
  const [sort, setSort] = useState<SortKey>("value");
  const [query, setQuery] = useState("");
  const [open, setOpen] = useState<string | null>(null);
  const [page, setPage] = useState(0);

  async function load(event: React.FormEvent) {
    event.preventDefault();
    const name = nickname.trim();
    if (!name) return;
    setLoading(true);
    setError(null);
    setOpen(null);
    setPage(0);
    try {
      const response = await fetch(
        `/api/inventory-value?nickname=${encodeURIComponent(name)}`,
      );
      const body = await response.json();
      if (!response.ok) throw new Error(body.error ?? response.statusText);
      setData(body as InventoryValueResponse);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
      setData(null);
    } finally {
      setLoading(false);
    }
  }

  const rows = useMemo(() => {
    if (!data) return [];
    const q = query.trim().toLowerCase();
    const filtered = data.collections.filter(
      (c) =>
        tiers.has(c.tier) &&
        (!q ||
          c.collectionId.toLowerCase().includes(q) ||
          c.class.toLowerCase().includes(q)),
    );
    const by: Record<SortKey, (c: ValuedCollection) => number | string> = {
      value: (c) => c.valueUsd ?? -1,
      floor: (c) => c.floorUsd ?? -1,
      listings: (c) => c.listings,
      owned: (c) => c.owned,
      supply: (c) => -(c.copiesInExistence ?? Number.MAX_SAFE_INTEGER),
      name: (c) => c.collectionId,
    };
    const key = by[sort];
    return [...filtered].sort((a, b) => {
      const x = key(a);
      const y = key(b);
      return typeof x === "string"
        ? x.localeCompare(y as string)
        : (y as number) - x;
    });
  }, [data, tiers, sort, query]);

  const liquidOnly = data?.totals.byTier.liquid.valueUsd ?? 0;
  const pageCount = Math.max(1, Math.ceil(rows.length / PAGE_SIZE));
  const currentPage = Math.min(page, pageCount - 1);
  const pageRows = rows.slice(
    currentPage * PAGE_SIZE,
    (currentPage + 1) * PAGE_SIZE,
  );
  const pager = (
    <Pager
      page={currentPage}
      pageCount={pageCount}
      total={rows.length}
      onPage={(next) => {
        setPage(next);
        setOpen(null);
      }}
    />
  );

  return (
    <div className="mx-auto max-w-7xl space-y-6">
      <div>
        <h1 className="text-xl font-semibold">Inventory value (dev)</h1>
        <p className="text-sm text-muted-foreground">
          Wallet from our indexer, prices from objekt.top&apos;s public market
          API (asking prices in Discoverable Sale lists, not sales). Snapshot
          cached 30 min on the dev server.
        </p>
      </div>

      <form onSubmit={load} className="flex max-w-md gap-2">
        <Input
          value={nickname}
          onChange={(e) => setNickname(e.target.value)}
          placeholder="Cosmo nickname"
          autoFocus
        />
        <Button type="submit" disabled={loading}>
          {loading ? "Loading…" : "Value"}
        </Button>
      </form>

      {error && <p className="text-sm text-destructive">{error}</p>}

      {data && (
        <>
          <div className="grid gap-3 sm:grid-cols-3">
            <Stat
              label="Naive total (floor × copies, every priced tier)"
              value={usd(data.totals.naiveValueUsd)}
            />
            <Stat label="Liquid tier only" value={usd(liquidOnly)} />
            <Stat
              label="Transferable objekts / collections"
              value={`${data.totals.objekts} / ${data.totals.collections}`}
            />
          </div>
          <p className="text-xs text-muted-foreground">
            {data.nickname} · {data.address} · market fetched{" "}
            {new Date(data.marketFetchedAt).toLocaleTimeString()} ·{" "}
            {data.totals.excludedUntransferable} non-transferable objekts left
            out
          </p>

          <ValueChart
            collections={rows}
            onPickGroup={(by, key) => {
              setPage(0);
              setOpen(null);
              if (by === "tier") {
                setTiers(new Set([key as ValueTier]));
              } else {
                setQuery(key);
              }
            }}
          />

          <div className="flex flex-wrap gap-2">
            {TIERS.map(({ tier, label, hint }) => {
              const t = data.totals.byTier[tier];
              const on = tiers.has(tier);
              return (
                <button
                  key={tier}
                  type="button"
                  title={hint}
                  onClick={() => {
                    setPage(0);
                    setTiers((prev) => {
                      const next = new Set(prev);
                      if (on) next.delete(tier);
                      else next.add(tier);
                      return next;
                    });
                  }}
                  className={`rounded-md border px-3 py-1.5 text-left text-xs ${
                    on ? "border-foreground/40" : "opacity-40"
                  }`}
                >
                  <TierBadge tier={tier} label={label} /> {t.collections} coll ·{" "}
                  {usd(t.valueUsd)}
                </button>
              );
            })}
          </div>

          <div className="flex flex-wrap items-center gap-2 text-sm">
            <Input
              value={query}
              onChange={(e) => {
                setQuery(e.target.value);
                setPage(0);
              }}
              placeholder="Filter: member, season, class…"
              className="max-w-xs"
            />
            <label className="flex items-center gap-1">
              Sort
              <select
                value={sort}
                onChange={(e) => {
                  setSort(e.target.value as SortKey);
                  setPage(0);
                }}
                className="rounded-md border bg-background px-2 py-1"
              >
                <option value="value">Value</option>
                <option value="floor">Floor</option>
                <option value="listings">Listings</option>
                <option value="owned">Owned</option>
                <option value="supply">Rarest (fewest copies)</option>
                <option value="name">Name</option>
              </select>
            </label>
          </div>

          {pager}

          <div className="overflow-x-auto rounded-md border">
            <table className="w-full text-sm">
              <thead className="bg-muted/50 text-left text-xs text-muted-foreground">
                <tr>
                  <th className="p-2" />
                  <th className="p-2">Collection</th>
                  <th className="p-2">Class</th>
                  <th className="p-2 text-right">Owned</th>
                  <th className="p-2">Serials</th>
                  <th className="p-2 text-right">Copies</th>
                  <th className="p-2 text-right">Listings</th>
                  <th className="p-2 text-right">Floor</th>
                  <th className="p-2 text-right">Expected</th>
                  <th className="p-2 text-right">Price</th>
                  <th className="p-2">Tier</th>
                  <th className="p-2 text-right">Value</th>
                </tr>
              </thead>
              <tbody>
                {pageRows.map((c) => (
                  <Fragment key={c.collectionId}>
                    <tr
                      className="cursor-pointer border-t hover:bg-muted/30"
                      onClick={() =>
                        setOpen(open === c.collectionId ? null : c.collectionId)
                      }
                    >
                      <td className="p-1">
                        {/* biome-ignore lint/performance/noImgElement: dev tool */}
                        <img
                          src={c.thumbnailImage}
                          alt=""
                          className="h-12 w-auto rounded"
                          loading="lazy"
                        />
                      </td>
                      <td className="p-2">
                        <div>{c.collectionId}</div>
                        <div className="text-xs text-muted-foreground">
                          {c.slug ?? "no objekt.top slug"}
                        </div>
                      </td>
                      <td className="p-2">{c.class}</td>
                      <td className="p-2 text-right tabular-nums">{c.owned}</td>
                      <td className="max-w-40 truncate p-2 text-xs tabular-nums">
                        {c.serials
                          .slice(0, 6)
                          .map((s) => `#${s.serial}${s.estimated ? "~" : ""}`)
                          .join(" ")}
                        {c.serials.length > 6 && " …"}
                      </td>
                      <td className="p-2 text-right tabular-nums">
                        {c.copiesInExistence ?? "—"}
                      </td>
                      <td className="p-2 text-right tabular-nums">
                        {c.listings || "—"}
                        {c.sellers > 0 && (
                          <span className="ml-1 text-xs text-muted-foreground">
                            ({c.sellersChecked ? "" : "~"}
                            {c.sellers} {c.sellers === 1 ? "seller" : "sellers"}
                            )
                          </span>
                        )}
                        {c.hasQyop && (
                          <span className="ml-1 text-xs text-muted-foreground">
                            +QYOP
                          </span>
                        )}
                      </td>
                      <td className="p-2 text-right tabular-nums">
                        {usd(c.floorUsd)}
                      </td>
                      <td className="p-2 text-right tabular-nums">
                        {usd(c.expectedUsd)}
                      </td>
                      <td className="p-2 text-right tabular-nums">
                        {usd(c.priceUsd)}
                      </td>
                      <td className="p-2">
                        <TierBadge tier={c.tier} />
                      </td>
                      <td className="p-2 text-right font-medium tabular-nums">
                        {usd(c.valueUsd)}
                      </td>
                    </tr>
                    {open === c.collectionId && (
                      <tr className="border-t bg-muted/20">
                        <td colSpan={12} className="p-3">
                          {c.slug ? (
                            <Detail slug={c.slug} />
                          ) : (
                            <p className="text-xs text-muted-foreground">
                              objekt.top doesn&apos;t know this collection.
                            </p>
                          )}
                        </td>
                      </tr>
                    )}
                  </Fragment>
                ))}
              </tbody>
            </table>
          </div>

          {pager}
        </>
      )}
    </div>
  );
}

function Pager({
  page,
  pageCount,
  total,
  onPage,
}: {
  page: number;
  pageCount: number;
  total: number;
  onPage: (page: number) => void;
}) {
  const from = total === 0 ? 0 : page * PAGE_SIZE + 1;
  const to = Math.min(total, (page + 1) * PAGE_SIZE);
  return (
    <div className="flex items-center gap-2 text-sm">
      <Button
        variant="outline"
        size="sm"
        disabled={page === 0}
        onClick={() => onPage(0)}
      >
        First
      </Button>
      <Button
        variant="outline"
        size="sm"
        disabled={page === 0}
        onClick={() => onPage(page - 1)}
      >
        Prev
      </Button>
      <span className="tabular-nums text-muted-foreground">
        {from}–{to} of {total} · page {page + 1} / {pageCount}
      </span>
      <Button
        variant="outline"
        size="sm"
        disabled={page >= pageCount - 1}
        onClick={() => onPage(page + 1)}
      >
        Next
      </Button>
      <Button
        variant="outline"
        size="sm"
        disabled={page >= pageCount - 1}
        onClick={() => onPage(pageCount - 1)}
      >
        Last
      </Button>
    </div>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-md border p-3">
      <div className="text-xs text-muted-foreground">{label}</div>
      <div className="text-2xl font-semibold tabular-nums">{value}</div>
    </div>
  );
}

const detailCache = new Map<string, Promise<CollectionMarketDetail>>();

function fetchDetail(slug: string) {
  let promise = detailCache.get(slug);
  if (!promise) {
    promise = fetch(
      `/api/inventory-value/detail?slug=${encodeURIComponent(slug)}`,
    ).then(async (response) => {
      const body = await response.json();
      if (!response.ok) throw new Error(body.error ?? response.statusText);
      return body as CollectionMarketDetail;
    });
    promise.catch(() => detailCache.delete(slug));
    detailCache.set(slug, promise);
  }
  return promise;
}

function Detail({ slug }: { slug: string }) {
  const [detail, setDetail] = useState<CollectionMarketDetail | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [started, setStarted] = useState<string | null>(null);

  if (started !== slug) {
    setStarted(slug);
    setDetail(null);
    setError(null);
    fetchDetail(slug).then(setDetail, (e: unknown) =>
      setError(e instanceof Error ? e.message : String(e)),
    );
  }

  if (error) return <p className="text-xs text-destructive">{error}</p>;
  if (!detail) return <p className="text-xs text-muted-foreground">Loading…</p>;

  const priced = detail.listings.filter((l) => l.usdPrice !== null);
  const sellers = new Set(priced.map((l) => l.seller ?? "?")).size;
  const first = detail.history[0];
  const last = detail.history.at(-1);

  return (
    <div className="grid gap-4 text-xs md:grid-cols-[16rem_1fr]">
      <div className="space-y-1">
        <Row k="Listings (all)" v={detail.stats.total} />
        <Row k="Priced listings (cheapest 100)" v={priced.length} />
        <Row
          k="Sellers (all / priced)"
          v={`${detail.stats.sellers} / ${sellers}`}
        />
        <Row k="Floor" v={usd(detail.stats.floorPrice)} />
        <Row k="Median" v={usd(detail.stats.medianPrice)} />
        <Row k="Max" v={usd(detail.stats.maxPrice)} />
        <Row
          k="30d floor"
          v={
            first && last
              ? `${usd(first.floorUsd)} → ${usd(last.floorUsd)}`
              : "—"
          }
        />
        <Row
          k="30d median"
          v={
            first && last
              ? `${usd(first.medianUsd)} → ${usd(last.medianUsd)}`
              : "—"
          }
        />
        <Row
          k="30d listing count"
          v={
            first && last
              ? `${first.listingCount} → ${last.listingCount} (${detail.history.length} days)`
              : "—"
          }
        />
      </div>
      <div className="max-h-72 overflow-y-auto">
        <table className="w-full">
          <thead className="text-left text-muted-foreground">
            <tr>
              <th className="p-1">Price</th>
              <th className="p-1">USD</th>
              <th className="p-1">Serial</th>
              <th className="p-1">Seller</th>
              <th className="p-1">Note</th>
            </tr>
          </thead>
          <tbody>
            {detail.listings.map((l, i) => (
              // biome-ignore lint/suspicious/noArrayIndexKey: listings have no stable id here
              <tr key={i} className="border-t">
                <td className="p-1 tabular-nums">
                  {l.isQyop
                    ? "QYOP"
                    : l.price === null
                      ? "—"
                      : `${l.price} ${l.currency ?? ""}`}
                </td>
                <td className="p-1 tabular-nums">{usd(l.usdPrice)}</td>
                <td className="p-1 tabular-nums">{l.serial ?? "—"}</td>
                <td className="p-1">{l.seller ?? "—"}</td>
                <td className="max-w-64 truncate p-1" title={l.note ?? ""}>
                  {l.note}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

function Row({ k, v }: { k: string; v: string | number }) {
  return (
    <div className="flex justify-between gap-2">
      <span className="text-muted-foreground">{k}</span>
      <span className="tabular-nums">{v}</span>
    </div>
  );
}
