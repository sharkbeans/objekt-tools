import { type NextRequest, NextResponse } from "next/server";
import {
  CosmoUnavailableError,
  resolveNickname,
  validateNickname,
} from "@/lib/cosmo/resolve-nickname";
import { valueWallet } from "@/lib/dev/inventory-value";
import { describeError } from "@/lib/indexer-fallback";

export const dynamic = "force-dynamic";

// GET /api/dev/inventory-value?nickname=[&fresh=1]
// Dev only: a wallet priced against objekt.top's market listings. Cached
// per wallet for a few minutes; fresh=1 values it again.
export async function GET(request: NextRequest) {
  if (process.env.NODE_ENV === "production") {
    return NextResponse.json({ error: "Not found" }, { status: 404 });
  }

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

  try {
    const fresh = request.nextUrl.searchParams.get("fresh") === "1";
    return NextResponse.json(await valueWallet(nickname, address, { fresh }));
  } catch (error) {
    return NextResponse.json(
      { error: `Could not value wallet: ${describeError(error)}` },
      { status: 502 },
    );
  }
}
