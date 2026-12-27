import { type NextRequest, NextResponse } from "next/server";
import { describeError } from "@/lib/indexer-fallback";
import { getCollectionMarketDetail } from "@/lib/inventory-value";
import { inventoryValueRateLimit } from "@/lib/inventory-value-rate-limit";

export const dynamic = "force-dynamic";

// GET /api/inventory-value/detail?slug=[&reprint=1]
// One collection's objekt.top market stats, listings and history. Where it has
// been reprinted, its originals' only, or with reprint=1 its reprints'.
export async function GET(request: NextRequest) {
  const limited = await inventoryValueRateLimit(request, "detail");
  if (limited) return limited;
  const slug = request.nextUrl.searchParams.get("slug") ?? "";
  if (!/^[a-z0-9-]{1,128}$/.test(slug)) {
    return NextResponse.json({ error: "Bad slug" }, { status: 400 });
  }
  const reprint = request.nextUrl.searchParams.get("reprint") === "1";
  try {
    return NextResponse.json(await getCollectionMarketDetail(slug, reprint));
  } catch (error) {
    return NextResponse.json({ error: describeError(error) }, { status: 502 });
  }
}
