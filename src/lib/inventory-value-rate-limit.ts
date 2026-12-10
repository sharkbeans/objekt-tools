import { type NextRequest, NextResponse } from "next/server";
import { getSession } from "@/lib/auth-server";
import { getClientIp } from "@/lib/client-ip";
import { redis } from "@/lib/redis";

// Per-minute budgets for the inventory value API. Each call can fan out to
// objekt.top (a wallet's per-collection price history above all), so these
// stay modest; signed-in users get more, counted by user rather than by IP.
// Fails open when Redis is down, like the other public read pages.
const LIMITS = {
  wallet: { anonymous: 10, signedIn: 30 },
  history: { anonymous: 10, signedIn: 30 },
  detail: { anonymous: 30, signedIn: 90 },
} as const;

export type InventoryValueAction = keyof typeof LIMITS;

/** A 429 response when over budget, otherwise null. */
export async function inventoryValueRateLimit(
  request: NextRequest,
  action: InventoryValueAction,
): Promise<NextResponse | null> {
  const session = await getSession();
  const id = session?.user.id
    ? `user:${session.user.id}`
    : `ip:${getClientIp(request)}`;
  const limit = session ? LIMITS[action].signedIn : LIMITS[action].anonymous;
  const key = `rate-limit:inventory-value:${action}:${id}`;
  try {
    const attempts = await redis.incr(key);
    if (attempts === 1) await redis.expire(key, 60);
    if (attempts > limit) {
      return NextResponse.json(
        { error: "Too many requests. Try again later." },
        { status: 429, headers: { "Retry-After": "60" } },
      );
    }
  } catch {
    // Redis unavailable: skip rate limiting.
  }
  return null;
}
