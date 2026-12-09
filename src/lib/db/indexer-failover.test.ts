import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  createSourceRuntime,
  deriveSerialEstimated,
  IndexerFailoverPool,
  type IndexerSourceName,
  isSourceDownError,
} from "@/lib/db/indexer-failover";

// pg's DatabaseError carries the server's severity and SQLSTATE code.
function serverError(code: string, message = `server error ${code}`): Error {
  return Object.assign(new Error(message), { severity: "ERROR", code });
}

function refused(): Error {
  return Object.assign(new Error("connect ECONNREFUSED 127.0.0.1:5432"), {
    code: "ECONNREFUSED",
  });
}

type Call = { source: IndexerSourceName; args: unknown[] };

type FakeSource = {
  hasSerialEstimated?: boolean;
  /** The newest transfer's time, for the freshness check. */
  newest?: number | null;
  fail?: (args: unknown[]) => Error | undefined;
};

function setup(
  sources: Partial<Record<IndexerSourceName, FakeSource>>,
  options: {
    order?: IndexerSourceName[];
    cooldownMs?: number;
    maxLagMs?: number;
  } = {},
) {
  let now = 1_000;
  const calls: Call[] = [];
  const logs: string[] = [];
  const runtime = {
    primary: createSourceRuntime(),
    secondary: createSourceRuntime(),
  };
  const order = options.order ?? (Object.keys(sources) as IndexerSourceName[]);

  const pool = new IndexerFailoverPool({
    sources: () => order,
    runtime: (source) => runtime[source],
    cooldownMs: () => options.cooldownMs ?? 30_000,
    // Off unless a test is about it, so the background check adds no calls.
    maxLagMs: () => options.maxLagMs ?? 0,
    now: () => now,
    log: (message) => logs.push(message),
    getPool: (source) => ({
      totalCount: source === "primary" ? 1 : 2,
      idleCount: 0,
      waitingCount: 0,
      connect: async () => ({ source }),
      query: async (...args: unknown[]) => {
        calls.push({ source, args });
        const fake = sources[source];
        const failure = fake?.fail?.(args);
        if (failure) throw failure;
        const text =
          typeof args[0] === "string"
            ? args[0]
            : (args[0] as { text: string }).text;
        if (text.includes("information_schema.columns")) {
          return { rows: [{ present: fake?.hasSerialEstimated ?? true }] };
        }
        if (text.includes("max(timestamp)")) {
          const newest = fake?.newest;
          return {
            rows: [{ newest: newest == null ? null : new Date(newest) }],
          };
        }
        return { rows: [{ via: source }] };
      },
    }),
  });

  return {
    pool,
    calls,
    logs,
    runtime,
    advance: (ms: number) => {
      now += ms;
    },
    freshnessCalls: () =>
      calls.filter((call) => String(call.args[0]).includes("max(timestamp)")),
  };
}

async function via(pool: IndexerFailoverPool, text = "select 1") {
  const result = (await pool.query(text)) as { rows: Array<{ via: string }> };
  return result.rows[0]?.via;
}

describe("isSourceDownError", () => {
  it("treats errors without a server reply as the source being down", () => {
    assert.equal(isSourceDownError(refused()), true);
    assert.equal(
      isSourceDownError(new Error("timeout exceeded when trying to connect")),
      true,
    );
    assert.equal(isSourceDownError(new Error("Query read timeout")), true);
    assert.equal(isSourceDownError("not even an error"), true);
  });

  it("treats connection-class server errors as the source being down", () => {
    for (const code of ["08006", "28P01", "3D000", "53300", "57P01", "57P03"]) {
      assert.equal(isSourceDownError(serverError(code)), true, code);
    }
  });

  it("blames the query for any other server error", () => {
    for (const code of ["42703", "42601", "22P02", "57014", "40001"]) {
      assert.equal(isSourceDownError(serverError(code)), false, code);
    }
  });
});

describe("deriveSerialEstimated", () => {
  it("rewrites every way drizzle renders the column", () => {
    assert.equal(
      deriveSerialEstimated(
        'select count(*) filter (where "serial_estimated"), "serial_estimated" from "objekt"',
      ),
      'select count(*) filter (where ("serial" <= 0)), ("serial" <= 0) from "objekt"',
    );
    assert.equal(
      deriveSerialEstimated(
        'select "objekt"."serial", "objekt"."serial_estimated" from "objekt" inner join "collection" on true order by ("objekt"."serial_estimated" and "objekt"."serial" <= 0)',
      ),
      'select "objekt"."serial", ("objekt"."serial" <= 0) from "objekt" inner join "collection" on true order by (("objekt"."serial" <= 0) and "objekt"."serial" <= 0)',
    );
  });

  it("leaves other queries alone", () => {
    const text = 'select "objekt"."serial" from "objekt"';
    assert.equal(deriveSerialEstimated(text), text);
  });
});

describe("IndexerFailoverPool", () => {
  it("reads from the preferred source while it answers", async () => {
    const { pool, calls } = setup({ primary: {}, secondary: {} });
    assert.equal(await via(pool), "primary");
    assert.deepEqual(
      calls.map((call) => call.source),
      ["primary"],
    );
  });

  it("retries a query on the other source when the preferred one is down, then skips it for the cooldown", async () => {
    let primaryDown = true;
    const { pool, calls, runtime, logs, advance } = setup({
      primary: { fail: () => (primaryDown ? refused() : undefined) },
      secondary: {},
    });

    assert.equal(await via(pool), "secondary");
    assert.equal(runtime.primary.downUntilMs, 31_000);
    assert.match(runtime.primary.lastFailureReason ?? "", /ECONNREFUSED/);
    assert.equal(pool.activeSource(), "secondary");
    assert.equal(logs.length, 1);
    assert.match(logs[0], /primary failed .*reading from secondary for 30s/);

    calls.length = 0;
    assert.equal(await via(pool), "secondary");
    assert.deepEqual(
      calls.map((call) => call.source),
      ["secondary"],
    );

    // Past the cooldown the primary is tried first again.
    primaryDown = false;
    advance(30_001);
    assert.equal(await via(pool), "primary");
    assert.equal(runtime.primary.downUntilMs, 0);
    assert.match(logs.at(-1) ?? "", /primary is answering again/);
  });

  it("does not retry a query the server rejected", async () => {
    const { pool, calls, runtime } = setup({
      primary: { fail: () => serverError("42601", "syntax error") },
      secondary: {},
    });
    await assert.rejects(pool.query("selec 1") as Promise<unknown>, {
      message: "syntax error",
    });
    assert.deepEqual(
      calls.map((call) => call.source),
      ["primary"],
    );
    assert.equal(runtime.primary.downUntilMs, 0);
  });

  it("tries every source before failing, and still tries them once all are cooling down", async () => {
    const { pool, calls, logs } = setup({
      primary: { fail: () => refused() },
      secondary: {
        fail: () => new Error("timeout exceeded when trying to connect"),
      },
    });
    await assert.rejects(pool.query("select 1") as Promise<unknown>, {
      message: "timeout exceeded when trying to connect",
    });
    assert.deepEqual(
      calls.map((call) => call.source),
      ["primary", "secondary"],
    );
    assert.match(logs.at(-1) ?? "", /no other indexer to read from/);

    calls.length = 0;
    await assert.rejects(pool.query("select 1") as Promise<unknown>);
    assert.deepEqual(
      calls.map((call) => call.source),
      ["primary", "secondary"],
    );
    // Already down: no second round of log lines.
    assert.equal(logs.length, 2);
  });

  it("prefers the secondary when it is listed first", async () => {
    const { pool } = setup(
      { primary: {}, secondary: {} },
      { order: ["secondary", "primary"] },
    );
    assert.equal(await via(pool), "secondary");
    assert.equal(pool.totalCount, 2);
  });

  it("works with a single source", async () => {
    const { pool, calls } = setup({ primary: { fail: () => refused() } });
    await assert.rejects(pool.query("select 1") as Promise<unknown>, {
      message: /ECONNREFUSED/,
    });
    calls.length = 0;
    await assert.rejects(pool.query("select 1") as Promise<unknown>);
    assert.deepEqual(
      calls.map((call) => call.source),
      ["primary"],
    );
  });

  it("derives serial_estimated on a source without the column, checking for it once", async () => {
    const { pool, calls } = setup({
      primary: { fail: () => refused() },
      secondary: { hasSerialEstimated: false },
    });
    const config = {
      text: 'select "objekt"."serial_estimated" from "objekt" where "objekt"."owner" = $1',
      values: ["0xabc"],
      rowMode: "array",
    };

    await pool.query(config);
    await pool.query(config);

    const secondaryCalls = calls.filter((call) => call.source === "secondary");
    const probes = secondaryCalls.filter((call) =>
      String(call.args[0]).includes("information_schema"),
    );
    assert.equal(probes.length, 1);
    const sent = secondaryCalls.at(-1)?.args[0] as typeof config;
    assert.equal(
      sent.text,
      'select ("objekt"."serial" <= 0) from "objekt" where "objekt"."owner" = $1',
    );
    assert.deepEqual(sent.values, ["0xabc"]);
    assert.equal(sent.rowMode, "array");
    // The caller's config object is not mutated.
    assert.match(config.text, /serial_estimated/);
  });

  it("sends serial_estimated unchanged to a source that has the column", async () => {
    const { pool, calls } = setup({ primary: { hasSerialEstimated: true } });
    const text = 'select "serial_estimated" from "objekt"';
    await pool.query(text);
    assert.equal(calls.at(-1)?.args[0], text);
  });

  it("supports callback-style queries", async () => {
    const { pool } = setup({ primary: {} });
    const result = await new Promise((resolve, reject) => {
      const returned = pool.query(
        "select 1",
        [],
        (error: Error | null, value?: unknown) =>
          error ? reject(error) : resolve(value),
      );
      assert.equal(returned, undefined);
    });
    assert.deepEqual(result, { rows: [{ via: "primary" }] });
  });

  it("keeps a pinned read on its source, while its failure still reroutes everyone else", async () => {
    const { pool, calls } = setup({
      primary: { fail: () => refused() },
      secondary: {},
    });
    const primaryOnly = pool.pinnedTo("primary");

    await assert.rejects(primaryOnly.query("select 1") as Promise<unknown>);
    assert.deepEqual(
      calls.map((call) => call.source),
      ["primary"],
    );
    assert.equal(pool.activeSource(), "secondary");
  });

  it("probes a cooling-down source and puts it back in rotation once it answers", async () => {
    let primaryDown = true;
    const { pool, runtime } = setup({
      primary: { fail: () => (primaryDown ? refused() : undefined) },
      secondary: {},
    });

    const failed = await pool.probe("primary", 1_000);
    assert.equal(failed.ok, false);
    assert.equal(pool.activeSource(), "secondary");

    primaryDown = false;
    assert.deepEqual(await pool.probe("primary", 1_000), { ok: true });
    assert.equal(runtime.primary.downUntilMs, 0);
    assert.equal(pool.activeSource(), "primary");
  });

  it("reports each source's state", async () => {
    const { pool } = setup({
      primary: { fail: () => refused() },
      secondary: { hasSerialEstimated: false },
    });
    await pool.query('select "serial_estimated" from "objekt"');

    const [primary, secondary] = pool.states();
    assert.equal(primary.source, "primary");
    assert.equal(primary.preferred, true);
    assert.equal(primary.down, true);
    assert.equal(primary.downUntil, new Date(31_000).toISOString());
    assert.equal(primary.serialEstimated, "unknown");
    assert.equal(secondary.down, false);
    assert.equal(secondary.serialEstimated, "derived");
  });
});

describe("IndexerFailoverPool freshness", () => {
  const MIN = 60_000;
  const T = 1_000_000_000;

  it("reads from the fresher source while the preferred one is too far behind, until it catches up", async () => {
    const primary: FakeSource = { newest: T - 15 * MIN };
    const secondary: FakeSource = { newest: T };
    const { pool, runtime, logs, advance } = setup(
      { primary, secondary },
      { maxLagMs: 10 * MIN },
    );

    await pool.checkFreshness();
    assert.equal(runtime.primary.behind, true);
    assert.equal(runtime.secondary.behind, false);
    assert.equal(pool.activeSource(), "secondary");
    assert.equal(await via(pool), "secondary");
    assert.match(
      logs.at(-1) ?? "",
      /primary is 15min behind secondary; reading from secondary until it catches up/,
    );

    // Back under the threshold but not yet within half of it: still behind.
    primary.newest = T - 6 * MIN;
    advance(MIN);
    await pool.checkFreshness();
    assert.equal(runtime.primary.behind, true);

    primary.newest = T - 4 * MIN;
    advance(MIN);
    await pool.checkFreshness();
    assert.equal(runtime.primary.behind, false);
    assert.equal(pool.activeSource(), "primary");
    assert.match(logs.at(-1) ?? "", /primary has caught up/);
  });

  it("works the other way round when the secondary is preferred", async () => {
    const { pool } = setup(
      { primary: { newest: T }, secondary: { newest: T - 30 * MIN } },
      { order: ["secondary", "primary"], maxLagMs: 10 * MIN },
    );
    await pool.checkFreshness();
    assert.equal(pool.activeSource(), "primary");
  });

  it("still prefers an answering source that is behind over one that is down", async () => {
    let secondaryDown = false;
    const { pool, runtime, advance } = setup(
      {
        primary: { newest: T - 15 * MIN },
        secondary: {
          newest: T,
          fail: () => (secondaryDown ? refused() : undefined),
        },
      },
      { maxLagMs: 10 * MIN },
    );
    await pool.checkFreshness();
    assert.equal(pool.activeSource(), "secondary");

    // The secondary stops answering: nothing to compare with, so the
    // primary keeps its verdict, but it is the one source left answering.
    secondaryDown = true;
    advance(MIN);
    await pool.checkFreshness();
    assert.equal(runtime.primary.behind, true);
    assert.equal(runtime.secondary.downUntilMs > 0, true);
    assert.equal(pool.activeSource(), "primary");
    assert.equal(await via(pool), "primary");
  });

  it("compares at most once a minute, sharing a run between callers", async () => {
    const { pool, advance, freshnessCalls } = setup(
      { primary: { newest: T }, secondary: { newest: T } },
      { maxLagMs: 10 * MIN },
    );
    await Promise.all([pool.checkFreshness(), pool.checkFreshness()]);
    assert.equal(freshnessCalls().length, 2);

    advance(MIN - 1);
    await pool.checkFreshness();
    assert.equal(freshnessCalls().length, 2);

    advance(1);
    await pool.checkFreshness();
    assert.equal(freshnessCalls().length, 4);
  });

  it("is started in the background by queries", async () => {
    const { pool, freshnessCalls } = setup(
      { primary: { newest: T }, secondary: { newest: T } },
      { maxLagMs: 10 * MIN },
    );
    await pool.query("select 1");
    await pool.checkFreshness(); // joins the run the query started
    assert.equal(freshnessCalls().length, 2);
  });

  it("does nothing with a single source or with the check turned off", async () => {
    const single = setup({ primary: { newest: T } }, { maxLagMs: 10 * MIN });
    await single.pool.checkFreshness();
    assert.equal(single.freshnessCalls().length, 0);

    const off = setup(
      { primary: { newest: T - 60 * MIN }, secondary: { newest: T } },
      { maxLagMs: 0 },
    );
    await off.pool.checkFreshness();
    assert.equal(off.freshnessCalls().length, 0);
    assert.equal(off.pool.activeSource(), "primary");
  });

  it("ignores a source with no transfers yet", async () => {
    const { pool, runtime } = setup(
      { primary: { newest: null }, secondary: { newest: T } },
      { maxLagMs: 10 * MIN },
    );
    await pool.checkFreshness();
    assert.equal(runtime.primary.behind, false);
    assert.equal(pool.activeSource(), "primary");
  });

  it("reports each source's lag", async () => {
    const { pool } = setup(
      { primary: { newest: T - 15 * MIN }, secondary: { newest: T } },
      { maxLagMs: 10 * MIN },
    );
    await pool.checkFreshness();
    const [primary, secondary] = pool.states();
    assert.equal(
      primary.newestTransferAt,
      new Date(T - 15 * MIN).toISOString(),
    );
    assert.equal(primary.lagSeconds, 900);
    assert.equal(primary.behind, true);
    assert.equal(secondary.lagSeconds, 0);
    assert.equal(secondary.behind, false);
  });
});
