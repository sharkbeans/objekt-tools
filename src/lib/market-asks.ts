// Sales nobody records: payment happens off-chain, so there's no list of what
// sold for how much. But we can see what each copy was asking (a seller's
// sale list) and that it then went to another wallet (its transfers), which
// together make a likely sale. Transfers are public for good; asks aren't
// kept anywhere, so market-asks.server.ts keeps them.

import { COSMO_SPIN_ADDRESS } from "@/lib/indexer-constants";

/** A copy on sale: one seller's price for one token. */
export type Ask = {
  tokenId: string;
  slug: string;
  seller: string;
  /** In `currency`, as the seller wrote it. */
  price: number;
  currency: string;
};

export type OpenAsk = {
  id: number;
  tokenId: string;
  seller: string;
  price: number;
  currency: string;
};

const keyOf = (ask: { seller: string; tokenId: string }) =>
  `${ask.seller}|${ask.tokenId}`;

/**
 * What changed since the last scan. Sellers in `unread` had a list that
 * couldn't be read this time, so their missing asks may still be up.
 */
export function diffAsks(
  open: readonly OpenAsk[],
  current: readonly Ask[],
  unread: ReadonlySet<string>,
): { opened: Ask[]; repriced: number[]; ended: number[] } {
  const now = new Map(current.map((ask) => [keyOf(ask), ask]));
  const kept = new Set<string>();
  const repriced: number[] = [];
  const ended: number[] = [];
  for (const row of open) {
    const key = keyOf(row);
    const ask = now.get(key);
    if (ask && ask.price === row.price && ask.currency === row.currency) {
      kept.add(key);
    } else if (ask) {
      repriced.push(row.id);
    } else if (!unread.has(row.seller)) {
      ended.push(row.id);
    }
  }
  return {
    opened: [...now].flatMap(([key, ask]) => (kept.has(key) ? [] : [ask])),
    repriced,
    ended,
  };
}

/** One row of objekt.top's /transfers/{address}. */
export type TransferRow = {
  transfer: { from: string; to: string; timestamp: string };
  objekt: { id: string };
};

/** A transfer can land while a scan is reading, just before it's "seen". */
const SLACK_MS = 10 * 60 * 1000;
/**
 * Sellers often take a listing down once it's agreed and send it later, so
 * an ask that ended without a transfer is looked at again after this long.
 */
export const SETTLE_MS = 3 * 24 * 60 * 60 * 1000;

export type EndedAsk = {
  id: number;
  tokenId: string;
  seller: string;
  seenAt: Date;
  endedAt: Date;
};

export type AskOutcome = {
  id: number;
  outcome: "sent" | "spun" | "removed";
  sentTo: string | null;
  sentAt: Date | null;
};

/**
 * What became of one seller's ended asks, given their `transfers` (newest
 * first). Left out: those without a transfer so far that may yet have one.
 */
export function settleAsks(
  ended: readonly EndedAsk[],
  transfers: readonly TransferRow[],
  now: Date,
): AskOutcome[] {
  return ended.flatMap((ask): AskOutcome[] => {
    const sent = transfers.find(
      ({ transfer, objekt }) =>
        objekt.id === ask.tokenId &&
        transfer.from.toLowerCase() === ask.seller &&
        transfer.to.toLowerCase() !== ask.seller &&
        Date.parse(transfer.timestamp) >= ask.seenAt.getTime() - SLACK_MS,
    );
    if (sent) {
      const sentTo = sent.transfer.to.toLowerCase();
      return [
        {
          id: ask.id,
          outcome: sentTo === COSMO_SPIN_ADDRESS ? "spun" : "sent",
          sentTo,
          sentAt: new Date(sent.transfer.timestamp),
        },
      ];
    }
    return now.getTime() - ask.endedAt.getTime() >= SETTLE_MS
      ? [{ id: ask.id, outcome: "removed", sentTo: null, sentAt: null }]
      : [];
  });
}
