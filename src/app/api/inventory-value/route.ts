import { type NextRequest, NextResponse } from "next/server";
import {
  CosmoUnavailableError,
  resolveNickname,
  validateNickname,
} from "@/lib/cosmo/resolve-nickname";
import { describeError } from "@/lib/indexer-fallback";
import { valueWallet } from "@/lib/inventory-value";
import { inventoryValueRateLimit } from "@/lib/inventory-value-rate-limit";
import { IndexerUnavailableError } from "@/lib/owned-objekt-list";
import { viewerCanSeeValue } from "@/lib/value-privacy.server";

export const dynamic = "force-dynamic";

// GET /api/inventory-value?nickname=[&fresh=1]
// A wallet priced against objekt.top's market listings. Cached
// per wallet for a few minutes; fresh=1 values it again.
export async function GET(request: NextRequest) {
  const limited = await inventoryValueRateLimit(request, "wallet");
  if (limited) return limited;

  const nickname = request.nextUrl.searchParams.get("nickname")?.trim() ?? "";
  if (!nickname || !validateNickname(nickname)) {
    return NextResponse.json(
      { error: "Enter a Cosmo nickname" },
      { status: 400 },
    );
  }

  let address: string;
  try {
    const resolved = await resolveNickname(nickname);
    if (!resolved) {
      return NextResponse.json(
        { error: "Cosmo user not found" },
        { status: 404 },
      );
    }
    address = resolved.address;
  } catch (error) {
    if (error instanceof CosmoUnavailableError) {
      return NextResponse.json(
        { error: `Cosmo unavailable: ${describeError(error)}` },
        { status: 503 },
      );
    }
    throw error;
  }

  if (!(await viewerCanSeeValue(address))) {
    return NextResponse.json({ error: "Value hidden" }, { status: 403 });
  }

  try {
    const fresh = request.nextUrl.searchParams.get("fresh") === "1";
    return NextResponse.json(await valueWallet(nickname, address, { fresh }));
  } catch (error) {
    // Our own indexer, not the market: say so, so the page doesn't blame
    // objekt.top for it.
    if (error instanceof IndexerUnavailableError) {
      return NextResponse.json(
        { error: "Objekt data is unavailable", code: "indexer_unavailable" },
        { status: 503 },
      );
    }
    return NextResponse.json(
      { error: `Could not value wallet: ${describeError(error)}` },
      { status: 502 },
    );
  }
}
