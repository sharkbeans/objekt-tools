import assert from "node:assert/strict";
import test from "node:test";
import { type CosmoLoginHealth, nextLoginHealth } from "./login-health-state";

const ok = { ok: true } as const;
const fail = { ok: false, error: "401 Unauthorized" } as const;

/** Feed a run of results through, collecting the alerts each one raised. */
function run(results: (typeof ok | typeof fail)[]) {
  let state: CosmoLoginHealth | null = null;
  const alerts = results.map((result, i) => {
    const next = nextLoginHealth(state, result, 1_000 * (i + 1));
    state = next.health;
    return next.alert;
  });
  return { alerts, state: state as CosmoLoginHealth | null };
}

test("a single failed check doesn't alert", () => {
  assert.deepEqual(run([ok, fail, ok]).alerts, [null, null, null]);
});

test("two failures in a row alert once, however long it stays down", () => {
  assert.deepEqual(run([ok, fail, fail, fail, fail]).alerts, [
    null,
    null,
    "down",
    null,
    null,
  ]);
});

test("the first success after an alert says it recovered", () => {
  assert.deepEqual(run([fail, fail, ok, ok]).alerts, [
    null,
    "down",
    "recovered",
    null,
  ]);
});

test("a failing state keeps the last time it worked and the error", () => {
  const { state } = run([ok, fail, fail]);
  assert.equal(state?.ok, false);
  assert.equal(state?.lastOkAt, 1_000);
  assert.equal(state?.lastError, "401 Unauthorized");
  assert.equal(state?.consecutiveFailures, 2);
});
