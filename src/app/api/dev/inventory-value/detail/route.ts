import { type NextRequest, NextResponse } from "next/server";
import { getCollectionMarketDetail } from "@/lib/dev/inventory-value";
import { describeError } from "@/lib/indexer-fallback";

export const dynamic = "force-dynamic";

// GET /api/dev/inventory-value/detail?slug=
// Dev only: one collection's objekt.top market stats, listings and history.
export async function GET(request: NextRequest) {
  if (process.env.NODE_ENV === "production") {
    return NextResponse.json({ error: "Not found" }, { status: 404 });
  }
  const slug = request.nextUrl.searchParams.get("slug") ?? "";
  if (!/^[a-z0-9-]{1,128}$/.test(slug)) {
    return NextResponse.json({ error: "Bad slug" }, { status: 400 });
  }
  try {
    return NextResponse.json(await getCollectionMarketDetail(slug));
  } catch (error) {
    return NextResponse.json({ error: describeError(error) }, { status: 502 });
  }
}
