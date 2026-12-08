import { type NextRequest, NextResponse } from "next/server";
import { getSession } from "@/lib/auth-server";
import { getClientIp } from "@/lib/client-ip";
import { redis } from "@/lib/redis";

// Rate limiting for the per-nickname objekt reads under
// /api/objekts/by-nickname/[nickname]. Past a soft limit requests are slowed
// down rather than refused; past the hard limit they get a 429. Signed-in
// users get a larger budget, counted by user rather than by IP.
//
// Unlike isRateLimited() in rate-limit.ts this fails open when Redis is down:
// these are public read pages, and a Redis outage shouldn't take them down.

export type InventoryRateLimitAction = "page" | "verify" | "owned";

export type InventoryRateLimitResult =
  | { delayedMs: number; headers: HeadersInit }
  | { response: NextResponse };

const RATE_LIMIT_WINDOW_SECONDS = 60;

export async function applyInventoryRateLimit(
  request: NextRequest,
  action: InventoryRateLimitAction,
): Promise<InventoryRateLimitResult> {
  const session = await getSession();
  const rateLimitId = session?.user.id
    ? `user:${session.user.id}`
    : `ip:${getClientIp(request)}`;
  const policy = getInventoryRateLimitPolicy(Boolean(session), action);
  const key = `rate-limit:inventory-search:${action}:${rateLimitId}`;

  try {
    const attempts = await redis.incr(key);
    if (attempts === 1) await redis.expire(key, RATE_LIMIT_WINDOW_SECONDS);

    const remaining = Math.max(policy.hardLimit - attempts, 0);
    const headers: HeadersInit = {
      "Retry-After": String(RATE_LIMIT_WINDOW_SECONDS),
      "X-RateLimit-Limit": String(policy.hardLimit),
      "X-RateLimit-Remaining": String(remaining),
      "X-RateLimit-Reset": String(RATE_LIMIT_WINDOW_SECONDS),
    };

    if (attempts > policy.hardLimit) {
      return {
        response: NextResponse.json(
          {
            error: "Too many requests. Try again later.",
            code: "rate_limited",
          },
          { status: 429, headers },
        ),
      };
    }

    if (attempts <= policy.softLimit) {
      return { delayedMs: 0, headers };
    }

    const delayedMs = Math.min(
      policy.maxDelayMs,
      (attempts - policy.softLimit) * policy.delayStepMs,
    );
    return { delayedMs, headers };
  } catch {
    return { delayedMs: 0, headers: {} };
  }
}

export function getInventoryRateLimitPolicy(
  isAuthed: boolean,
  action: InventoryRateLimitAction,
) {
  if (action === "verify") {
    return isAuthed
      ? { softLimit: 20, hardLimit: 40, delayStepMs: 120, maxDelayMs: 1200 }
      : { softLimit: 6, hardLimit: 12, delayStepMs: 200, maxDelayMs: 1500 };
  }

  // "page" and "owned" are both one page of a paginated grid, so they get the
  // same budget, counted separately.
  return isAuthed
    ? { softLimit: 45, hardLimit: 90, delayStepMs: 75, maxDelayMs: 900 }
    : { softLimit: 10, hardLimit: 20, delayStepMs: 150, maxDelayMs: 1200 };
}

export function sleep(ms: number) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}
