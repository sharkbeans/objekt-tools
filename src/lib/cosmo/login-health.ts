import { checkCosmoLogin } from "@/lib/cosmo/client";
import {
  type CosmoLoginHealth,
  nextLoginHealth,
} from "@/lib/cosmo/login-health-state";
import { dmUser } from "@/lib/notify";
import { redis } from "@/lib/redis";

export type { CosmoLoginHealth } from "@/lib/cosmo/login-health-state";

const STATE_KEY = "cosmo-login-health:v1";

export async function readCosmoLoginHealth(): Promise<CosmoLoginHealth | null> {
  const raw = await redis.get(STATE_KEY);
  return raw ? (JSON.parse(raw) as CosmoLoginHealth) : null;
}

function alertMessage(alert: "down" | "recovered", health: CosmoLoginHealth) {
  if (alert === "recovered") {
    return "✅ Cosmo login is working again. Nickname lookups and the purchase ranking are back.";
  }
  const lastOk = health.lastOkAt
    ? `<t:${Math.floor(health.lastOkAt / 1000)}:R>`
    : "never (since checks began)";
  return [
    "⚠️ The server's Cosmo login is failing.",
    `Last worked: ${lastOk}. Error: ${health.lastError ?? "unknown"}`,
    "Nickname lookups and the Objekt purchase ranking are down until a fresh token is seeded into cosmo_token.",
  ].join("\n");
}

/**
 * Run one check, store the result, and DM the admin when the login breaks or
 * comes back. If a DM fails to send, the alert isn't marked as sent, so the
 * next check tries again instead of the outage going unreported.
 */
export async function checkCosmoLoginAndAlert(
  now = Date.now(),
): Promise<CosmoLoginHealth> {
  let result: { ok: true } | { ok: false; error: string };
  try {
    await checkCosmoLogin();
    result = { ok: true };
  } catch (error) {
    result = {
      ok: false,
      error: error instanceof Error ? error.message : String(error),
    };
  }

  const prev = await readCosmoLoginHealth().catch(() => null);
  const { health, alert } = nextLoginHealth(prev, result, now);

  const adminId = process.env.COSMO_ALERT_DISCORD_USER_ID;
  if (alert && adminId) {
    try {
      await dmUser(adminId, alertMessage(alert, health));
    } catch (error) {
      console.error(
        "[cosmo-login] alert DM failed",
        error instanceof Error ? error.message : String(error),
      );
      // Leave the alert unsent so the next check retries it.
      if (alert === "down") health.alerted = false;
      if (alert === "recovered") health.alerted = true;
    }
  }

  await redis.set(STATE_KEY, JSON.stringify(health)).catch(() => {});
  return health;
}
