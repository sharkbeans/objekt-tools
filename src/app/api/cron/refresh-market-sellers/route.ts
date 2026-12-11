import crypto from "node:crypto";
import { type NextRequest, NextResponse } from "next/server";
import { describeError } from "@/lib/indexer-fallback";
import { refreshMarketSellers } from "@/lib/market-sellers.server";

export const dynamic = "force-dynamic";

// GET /api/cron/refresh-market-sellers
// Called by the cron container every 30 minutes. Reads objekt.top's sale
// lists, for seller counts and the record of what copies were asking (see
// market-asks.ts). Self-throttled to once per 6 hours.
export async function GET(request: NextRequest) {
  const authHeader = request.headers.get("authorization") ?? "";
  const expected = `Bearer ${process.env.CRON_SECRET ?? ""}`;
  let authorized = false;
  try {
    authorized =
      authHeader.length === expected.length &&
      crypto.timingSafeEqual(Buffer.from(authHeader), Buffer.from(expected));
  } catch {
    authorized = false;
  }
  if (!authorized) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const start = Date.now();
  try {
    const refreshed = await refreshMarketSellers();
    return NextResponse.json({ refreshed, ms: Date.now() - start });
  } catch (error) {
    return NextResponse.json({ error: describeError(error) }, { status: 502 });
  }
}
