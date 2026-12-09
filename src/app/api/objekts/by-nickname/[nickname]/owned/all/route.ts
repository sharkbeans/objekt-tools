import { type NextRequest, NextResponse } from "next/server";
import {
  CosmoUnavailableError,
  resolveNickname,
  validateNickname,
} from "@/lib/cosmo/resolve-nickname";
import { describeError } from "@/lib/indexer-fallback";
import { applyInventoryRateLimit, sleep } from "@/lib/inventory-rate-limit";
import {
  getOwnedObjektChunk,
  getOwnedObjektSummary,
  IndexerUnavailableError,
} from "@/lib/owned-objekt-list";
import {
  type OwnedObjektChunkResponse,
  type OwnedObjektErrorCode,
  parseOwnedCursor,
} from "@/lib/owned-objekt-params";
import { withTimeout } from "@/lib/promise-timeout";
import { decodeRouteParam } from "@/lib/route-params";

export const dynamic = "force-dynamic";

// GET /api/objekts/by-nickname/[nickname]/owned/all?cursor=
// Every objekt the nickname's wallet owns, in chunks of OWNED_CHUNK_SIZE,
// newest first: the Objekts tab reads them all, then filters and sorts in
// the browser. The first chunk (no cursor) carries the wallet's counts.
// Indexer only, like ../route.ts: 503 indexer_unavailable when it is down.
export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ nickname: string }> },
) {
  const nickname = decodeRouteParam((await params).nickname);
  if (!nickname || !validateNickname(nickname)) {
    return errorResponse(400, "bad_request", "Nickname required");
  }

  const cursorParam = request.nextUrl.searchParams.get("cursor");
  const cursor = parseOwnedCursor(cursorParam);
  if (cursorParam !== null && cursor === null) {
    return errorResponse(400, "bad_request", "Invalid cursor");
  }

  const rateLimit = await applyInventoryRateLimit(request, "owned");
  if ("response" in rateLimit) return rateLimit.response;
  if (rateLimit.delayedMs > 0) await sleep(rateLimit.delayedMs);

  let address: string;
  try {
    const resolved = await resolveNickname(nickname);
    if (!resolved) {
      return errorResponse(404, "not_found", "Cosmo user not found");
    }
    address = resolved.address;
  } catch (error) {
    if (error instanceof CosmoUnavailableError) {
      return errorResponse(
        503,
        "cosmo_unavailable",
        "Cosmo is temporarily unavailable. Try again later.",
      );
    }
    throw error;
  }

  try {
    const [summary, chunk] = await withTimeout(
      Promise.all([
        cursor === null ? getOwnedObjektSummary(address) : null,
        getOwnedObjektChunk(address, cursor),
      ]),
      15_000,
      "Timed out loading owned objekts",
    );

    const body: OwnedObjektChunkResponse = { address, summary, ...chunk };
    return NextResponse.json(body, { headers: rateLimit.headers });
  } catch (error) {
    console.warn("Failed to load owned objekt chunk", {
      nickname,
      address,
      reason:
        error instanceof IndexerUnavailableError && error.cause
          ? describeError(error.cause)
          : describeError(error),
    });
    return errorResponse(
      503,
      "indexer_unavailable",
      "Our objekt data source is unavailable right now. Try again in a minute.",
    );
  }
}

function errorResponse(
  status: number,
  code: OwnedObjektErrorCode,
  error: string,
) {
  return NextResponse.json({ error, code }, { status });
}
