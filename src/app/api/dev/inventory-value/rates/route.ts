import { NextResponse } from "next/server";
import { getUsdRates } from "@/lib/dev/inventory-value";
import { describeError } from "@/lib/indexer-fallback";

export const dynamic = "force-dynamic";

// GET /api/dev/inventory-value/rates
// Dev only: USD value of one unit of each currency.
export async function GET() {
  if (process.env.NODE_ENV === "production") {
    return NextResponse.json({ error: "Not found" }, { status: 404 });
  }
  try {
    return NextResponse.json(await getUsdRates());
  } catch (error) {
    return NextResponse.json(
      { error: `Could not load rates: ${describeError(error)}` },
      { status: 502 },
    );
  }
}
