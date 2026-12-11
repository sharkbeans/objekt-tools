import { NextResponse } from "next/server";
import { describeError } from "@/lib/indexer-fallback";
import { getUsdRates } from "@/lib/inventory-market-api";

export const dynamic = "force-dynamic";

// GET /api/inventory-value/rates
// USD value of one unit of each currency.
export async function GET() {
  try {
    return NextResponse.json(await getUsdRates());
  } catch (error) {
    return NextResponse.json(
      { error: `Could not load rates: ${describeError(error)}` },
      { status: 502 },
    );
  }
}
