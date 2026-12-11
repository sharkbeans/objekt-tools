import { type NextRequest, NextResponse } from "next/server";
import {
  getWalletHistory,
  HISTORY_RANGES,
  PRICED_TIERS,
  type WalletHistoryRequest,
} from "@/lib/inventory-value";
import { inventoryValueRateLimit } from "@/lib/inventory-value-rate-limit";

export const dynamic = "force-dynamic";

// The page asks for 300 (HISTORY_LIMIT), as each is a request to objekt.top.
// Only the dev debug table can ask for more.
const MAX_ITEMS = process.env.NODE_ENV === "production" ? 300 : 5000;

// POST /api/inventory-value/history  { range, items: [{ slug, owned, tier }], address? }
// A wallet's value per day from objekt.top's per-collection history.
export async function POST(request: NextRequest) {
  const limited = await inventoryValueRateLimit(request, "history");
  if (limited) return limited;
  const body = (await request
    .json()
    .catch(() => null)) as WalletHistoryRequest | null;
  const valid =
    body &&
    HISTORY_RANGES.includes(body.range) &&
    Array.isArray(body.items) &&
    body.items.length <= MAX_ITEMS &&
    (body.address === undefined ||
      (typeof body.address === "string" &&
        /^0x[0-9a-fA-F]{40}$/.test(body.address))) &&
    body.items.every(
      (item) =>
        typeof item.slug === "string" &&
        /^[a-z0-9-]{1,128}$/.test(item.slug) &&
        Number.isInteger(item.owned) &&
        item.owned > 0 &&
        (PRICED_TIERS as readonly string[]).includes(item.tier),
    );
  if (!valid) {
    return NextResponse.json({ error: "Bad request" }, { status: 400 });
  }
  return NextResponse.json(await getWalletHistory(body));
}
