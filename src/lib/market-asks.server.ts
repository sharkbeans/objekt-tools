// Records market-asks.ts's asks in the database, scan by scan.

import {
  and,
  eq,
  gt,
  inArray,
  isNotNull,
  isNull,
  lte,
  or,
  sql,
} from "drizzle-orm";
import { db } from "@/lib/db";
import { marketAsk } from "@/lib/db/schema";
import { getJson, getUsdRates } from "@/lib/inventory-market-api";
import {
  type Ask,
  diffAsks,
  type EndedAsk,
  SETTLE_MS,
  settleAsks,
  type TransferRow,
} from "@/lib/market-asks";

/** Any fixed number: only one scan may write at a time. */
const LOCK = 7_203_311;
const CHUNK = 1000;
/** More than this share of asks gone at once is a bad read, not sales. */
const MAX_ENDED_SHARE = 0.5;
/** Sellers whose transfers one scan looks up, and pages of 150 for each. */
const MAX_SELLERS = 60;
const MAX_PAGES = 5;
/** Stop looking for what became of an ask that ended longer ago. */
const GIVE_UP_MS = 14 * 24 * 60 * 60 * 1000;

const chunks = <T>(items: readonly T[]) =>
  Array.from({ length: Math.ceil(items.length / CHUNK) }, (_, i) =>
    items.slice(i * CHUNK, (i + 1) * CHUNK),
  );

/** Saves what changed between the last scan's asks and this one's. */
async function saveAsks(
  asks: readonly Ask[],
  unread: ReadonlySet<string>,
  at: Date,
  lastAt: Date | null,
): Promise<void> {
  const rates = await getUsdRates();
  await db.transaction(async (tx) => {
    const lock = await tx.execute<{ locked: boolean }>(
      sql`select pg_try_advisory_xact_lock(${LOCK}) as locked`,
    );
    if (!lock.rows[0]?.locked) return;
    const open = await tx
      .select({
        id: marketAsk.id,
        tokenId: marketAsk.tokenId,
        seller: marketAsk.seller,
        price: marketAsk.price,
        currency: marketAsk.currency,
      })
      .from(marketAsk)
      .where(isNull(marketAsk.endedAt));
    const { opened, repriced, ended } = diffAsks(open, asks, unread);
    if (ended.length > CHUNK && ended.length > open.length * MAX_ENDED_SHARE) {
      throw new Error(
        `${ended.length} of ${open.length} asks vanished at once`,
      );
    }
    for (const ids of chunks(repriced)) {
      await tx
        .update(marketAsk)
        .set({ endedAt: at, lastSeenAt: lastAt ?? at, outcome: "repriced" })
        .where(inArray(marketAsk.id, ids));
    }
    for (const ids of chunks(ended)) {
      await tx
        .update(marketAsk)
        .set({ endedAt: at, lastSeenAt: lastAt ?? at })
        .where(inArray(marketAsk.id, ids));
    }
    for (const rows of chunks(opened)) {
      await tx.insert(marketAsk).values(
        rows.map((ask) => {
          const rate = ask.currency === "USD" ? 1 : rates[ask.currency];
          return {
            ...ask,
            priceUsd: rate ? ask.price * rate : null,
            seenAt: at,
          };
        }),
      );
    }
  });
}

/** A seller's transfers, newest first, back to `since`. */
async function transfersBackTo(seller: string, since: number) {
  const rows: TransferRow[] = [];
  let cursor: { timestamp: string; id: string } | null | undefined;
  for (let page = 0; page < MAX_PAGES && cursor !== null; page++) {
    const params = new URLSearchParams({ type: "all" });
    if (cursor) {
      params.set("cursor[timestamp]", cursor.timestamp);
      params.set("cursor[id]", cursor.id);
    }
    const body = await getJson<{
      results?: TransferRow[];
      nextCursor?: { timestamp: string; id: string } | null;
    }>(`/transfers/${encodeURIComponent(seller)}?${params}`);
    rows.push(...(body.results ?? []));
    cursor = body.nextCursor ?? null;
    if (cursor && Date.parse(cursor.timestamp) < since) break;
  }
  return rows;
}

/**
 * Looks up what became of asks that ended: on the scan that noticed, and
 * again once there's been time to send it.
 */
async function settleEnded(at: Date): Promise<void> {
  const now = new Date();
  const rows = await db
    .select({
      id: marketAsk.id,
      tokenId: marketAsk.tokenId,
      seller: marketAsk.seller,
      seenAt: marketAsk.seenAt,
      endedAt: marketAsk.endedAt,
      lastSeenAt: marketAsk.lastSeenAt,
    })
    .from(marketAsk)
    .where(
      and(
        isNotNull(marketAsk.endedAt),
        isNull(marketAsk.outcome),
        gt(marketAsk.endedAt, new Date(now.getTime() - GIVE_UP_MS)),
        or(
          eq(marketAsk.endedAt, at),
          lte(marketAsk.endedAt, new Date(now.getTime() - SETTLE_MS)),
        ),
      ),
    );
  const bySeller = new Map<string, (EndedAsk & { from: number })[]>();
  for (const row of rows) {
    if (!row.endedAt) continue;
    const ask = {
      ...row,
      endedAt: row.endedAt,
      from: (row.lastSeenAt ?? row.seenAt).getTime(),
    };
    const list = bySeller.get(row.seller);
    if (list) list.push(ask);
    else bySeller.set(row.seller, [ask]);
  }
  const busiest = [...bySeller]
    .sort((a, b) => b[1].length - a[1].length)
    .slice(0, MAX_SELLERS);
  for (const [seller, asks] of busiest) {
    // Wallets only; a list whose owner is unknown has no transfers to read.
    if (!seller.startsWith("0x")) continue;
    try {
      const since = Math.min(...asks.map((ask) => ask.from));
      const transfers = await transfersBackTo(seller, since);
      for (const { id, ...outcome } of settleAsks(asks, transfers, now)) {
        await db.update(marketAsk).set(outcome).where(eq(marketAsk.id, id));
      }
    } catch (error) {
      // Left undecided: looked at again in three days.
      console.error(`Looking up ${seller}'s transfers failed:`, error);
    }
  }
}

/**
 * Keeps a scan's asks, and works out which of the ones that ended look sold.
 * `lastAt` is when the scan before it ran.
 */
export async function recordAsks({
  asks,
  unread,
  at,
  lastAt,
}: {
  asks: readonly Ask[];
  unread: ReadonlySet<string>;
  at: Date;
  lastAt: Date | null;
}): Promise<void> {
  await saveAsks(asks, unread, at, lastAt);
  await settleEnded(at);
}
