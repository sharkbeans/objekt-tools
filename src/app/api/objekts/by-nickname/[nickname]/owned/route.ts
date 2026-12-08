import { type NextRequest, NextResponse } from "next/server";
import {
  CosmoUnavailableError,
  resolveNickname,
  validateNickname,
} from "@/lib/cosmo/resolve-nickname";
import { describeError } from "@/lib/indexer-fallback";
import { applyInventoryRateLimit, sleep } from "@/lib/inventory-rate-limit";
import {
  getOwnedObjektCount,
  getOwnedObjektPage,
  getOwnedObjektSummary,
  IndexerUnavailableError,
} from "@/lib/owned-objekt-list";
import {
  hasOwnedObjektFilters,
  type OwnedObjektErrorCode,
  type OwnedObjektPageResponse,
  type OwnedObjektQuery,
  type OwnedObjektSummary,
  parseOwnedObjektParams,
} from "@/lib/owned-objekt-params";
import { withTimeout } from "@/lib/promise-timeout";
import { decodeRouteParam } from "@/lib/route-params";

export const dynamic = "force-dynamic";

// GET /api/objekts/by-nickname/[nickname]/owned
// Every objekt the nickname's wallet owns (transferable or not), one page at
// a time, with a count summary. Read from the indexer only: when it is down
// this answers 503 indexer_unavailable rather than trying objekt.top.
export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ nickname: string }> },
) {
  const nickname = decodeRouteParam((await params).nickname);
  if (!nickname || !validateNickname(nickname)) {
    return errorResponse(400, "bad_request", "Nickname required");
  }

  const parsed = parseOwnedObjektParams(request.nextUrl.searchParams);
  if (!parsed.ok) return errorResponse(400, "bad_request", parsed.error);
  const query = parsed.value;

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
    const summaryPromise = getOwnedObjektSummary(address);
    const [summary, filteredTotal, results] = await withTimeout(
      Promise.all([
        summaryPromise,
        filteredTotalFor(address, query, summaryPromise),
        getOwnedObjektPage(address, query),
      ]),
      7000,
      "Timed out loading owned objekts",
    );

    const body: OwnedObjektPageResponse = {
      address,
      page: query.page,
      limit: query.limit,
      sort: query.sort,
      filteredTotal,
      summary,
      results,
    };
    return NextResponse.json(body, { headers: rateLimit.headers });
  } catch (error) {
    console.warn("Failed to load owned objekts", {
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

// The summary already holds the totals for "no filters" and for a bare
// transferable filter, so those cost no extra query.
async function filteredTotalFor(
  address: string,
  query: OwnedObjektQuery,
  summaryPromise: Promise<OwnedObjektSummary>,
): Promise<number> {
  if (hasOwnedObjektFilters(query)) return getOwnedObjektCount(address, query);
  const summary = await summaryPromise;
  if (query.transferable === "yes") return summary.transferable;
  if (query.transferable === "no") return summary.total - summary.transferable;
  return summary.total;
}

function errorResponse(
  status: number,
  code: OwnedObjektErrorCode,
  error: string,
) {
  return NextResponse.json({ error, code }, { status });
}
