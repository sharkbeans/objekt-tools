import crypto from "node:crypto";
import { type NextRequest, NextResponse } from "next/server";
import { checkCosmoLoginAndAlert } from "@/lib/cosmo/login-health";

// GET /api/cron/check-cosmo-login
// Called by the cron container every 30 minutes. Makes one authenticated
// Cosmo call to prove the server's login still works, records the result for
// /api/health, and DMs COSMO_ALERT_DISCORD_USER_ID when it breaks or recovers.
export async function GET(request: NextRequest) {
  const authHeader = request.headers.get("authorization") ?? "";
  const expected = `Bearer ${process.env.CRON_SECRET ?? ""}`;
  let authorized = false;
  try {
    authorized =
      authHeader.length === expected.length &&
      crypto.timingSafeEqual(Buffer.from(authHeader), Buffer.from(expected));
  } catch {
    authorized = false;
  }
  if (!authorized) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const health = await checkCosmoLoginAndAlert();
  return NextResponse.json(health, { status: health.ok ? 200 : 502 });
}
