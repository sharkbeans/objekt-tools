/**
 * Whether the server's Cosmo login still works, from the periodic check
 * (`/api/cron/check-cosmo-login`, every 30 minutes). Nickname lookups and the
 * Objekt purchase ranking both ride on that login, and when it dies nothing
 * else notices — the token cron only talks to Cosmo near expiry, and its
 * failures are logged where nobody reads them.
 */
export type CosmoLoginHealth = {
  ok: boolean;
  checkedAt: number;
  lastOkAt: number | null;
  lastError: string | null;
  consecutiveFailures: number;
  /** A "down" DM has gone out and no "recovered" one since. */
  alerted: boolean;
};

export type LoginAlert = "down" | "recovered" | null;

// One failed check can be Cosmo having a bad minute; two in a row (an hour
// apart at the cron's pace) is worth waking someone for.
const FAILURES_BEFORE_ALERT = 2;

/**
 * The next state after a check, and whether it calls for a DM. Alerts fire
 * once per outage: "down" after the second failure in a row, "recovered" on
 * the first success after an alert — never on every check.
 */
export function nextLoginHealth(
  prev: CosmoLoginHealth | null,
  result: { ok: true } | { ok: false; error: string },
  now: number,
): { health: CosmoLoginHealth; alert: LoginAlert } {
  if (result.ok) {
    return {
      health: {
        ok: true,
        checkedAt: now,
        lastOkAt: now,
        lastError: null,
        consecutiveFailures: 0,
        alerted: false,
      },
      alert: prev?.alerted ? "recovered" : null,
    };
  }

  const consecutiveFailures = (prev?.consecutiveFailures ?? 0) + 1;
  const alreadyAlerted = prev?.alerted ?? false;
  const alert =
    !alreadyAlerted && consecutiveFailures >= FAILURES_BEFORE_ALERT
      ? "down"
      : null;
  return {
    health: {
      ok: false,
      checkedAt: now,
      lastOkAt: prev?.lastOkAt ?? null,
      lastError: result.error,
      consecutiveFailures,
      alerted: alreadyAlerted || alert === "down",
    },
    alert,
  };
}
