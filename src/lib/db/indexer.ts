import { drizzle } from "drizzle-orm/node-postgres";
import { Pool } from "pg";
import {
  createSourceRuntime,
  IndexerFailoverPool,
  type IndexerSourceName,
  type IndexerSourceRuntime,
  type IndexerSourceState,
} from "./indexer-failover";
import * as schema from "./indexer-schema";

type IndexerDb = ReturnType<typeof drizzle<typeof schema>>;

// Our own Base indexer is the primary; the old shared indexer, now on Base
// too, is an optional secondary that reads fail over to (indexer-failover.ts).
const SOURCE_URL_ENV: Record<IndexerSourceName, string> = {
  primary: "INDEXER_DATABASE_URL",
  secondary: "INDEXER_SECONDARY_DATABASE_URL",
};

// The primary keeps the `_indexerPool` slot: the test harness reads it.
const POOL_SLOT = {
  primary: "_indexerPool",
  secondary: "_indexerSecondaryPool",
} as const;

const _g = globalThis as typeof globalThis & {
  _indexerPool?: Pool;
  _indexerSecondaryPool?: Pool;
  _indexer?: IndexerDb;
  _indexerFailoverPool?: IndexerFailoverPool;
  _indexerSourceRuntime?: Record<IndexerSourceName, IndexerSourceRuntime>;
  _indexerLastRecycleAtMs?: Partial<Record<IndexerSourceName, number>>;
};

const RECYCLE_COOLDOWN_MS = 30_000;

// pg's checkout-timeout message: no client became available within
// connectionTimeoutMillis.
const CHECKOUT_TIMEOUT_MESSAGE = "timeout exceeded when trying to connect";

// The 2026-07-17/18 outages: every pool slot held by a checked-out client whose
// socket had died without the client ever being released, so the pool sat at
// max forever while holding zero live connections. Nothing inside pg reclaims
// those slots, so we do: a checkout timeout while all clients are checked out
// means the pool must be thrown away and rebuilt. totalCount === 0 instead
// means the server itself is unreachable — nothing to reclaim, don't recycle.
export function shouldRecycleOnError(
  error: unknown,
  stats: { totalCount: number; idleCount: number },
): boolean {
  if (!(error instanceof Error)) return false;
  if (!error.message.includes(CHECKOUT_TIMEOUT_MESSAGE)) return false;
  return stats.totalCount > 0 && stats.idleCount === 0;
}

function recyclePool(source: IndexerSourceName, pool: Pool): void {
  if (_g[POOL_SLOT[source]] !== pool) return;
  const now = Date.now();
  _g._indexerLastRecycleAtMs ??= {};
  const lastRecycleAtMs = _g._indexerLastRecycleAtMs;
  if (now - (lastRecycleAtMs[source] ?? 0) < RECYCLE_COOLDOWN_MS) return;
  lastRecycleAtMs[source] = now;
  _g[POOL_SLOT[source]] = undefined;
  console.warn(
    `Indexer ${source} pool exhausted by ${pool.totalCount} stuck clients; recycling pool`,
  );
  // end() resolves only after every checked-out client is released, which the
  // stuck clients never are — fire and forget so live clients can still drain.
  void pool.end().catch(() => {});
}

function attachRecycler(source: IndexerSourceName, pool: Pool): Pool {
  const observe = (result: unknown): unknown => {
    if (result && typeof (result as Promise<unknown>).catch === "function") {
      void (result as Promise<unknown>).catch((error: unknown) => {
        if (shouldRecycleOnError(error, pool)) recyclePool(source, pool);
      });
    }
    return result;
  };
  const target = pool as unknown as Record<
    "query" | "connect",
    (...args: unknown[]) => unknown
  >;
  for (const method of ["query", "connect"] as const) {
    const original = target[method].bind(pool);
    target[method] = (...args: unknown[]) => observe(original(...args));
  }
  return pool;
}

function getPool(source: IndexerSourceName): Pool {
  const slot = POOL_SLOT[source];
  if (!_g[slot]) {
    const urlEnv = SOURCE_URL_ENV[source];
    const url = process.env[urlEnv];
    if (!url) throw new Error(`${urlEnv} is not configured`);
    const connectionTimeoutMillis = Number(
      process.env.INDEXER_CONNECTION_TIMEOUT_MS ?? 3000,
    );
    const queryTimeoutMillis = Number(
      process.env.INDEXER_QUERY_TIMEOUT_MS ?? 30000,
    );
    // The indexer is reached over the public internet, so a silently dropped
    // TCP connection (NAT/firewall pruning) would otherwise hang its query
    // forever and permanently leak the checked-out client — eight of those
    // and the pool is exhausted (attachRecycler then rebuilds it). keepAlive detects
    // dead sockets, query_timeout is the client-side backstop that destroys
    // the connection when the server can't respond at all, and
    // maxLifetimeSeconds recycles connections before middleboxes give up on
    // them. Do NOT set statement_timeout here: pg sends it as a startup
    // parameter, which the indexer's connection pooler rejects
    // ("unsupported startup parameter"), breaking every connection.
    //
    // If INDEXER_DATABASE_URL points at the optional local indexer-pgbouncer
    // sidecar (see docs/plans/indexer-pgbouncer-sidecar.md) instead of the
    // remote directly, this pool is then talking pooler-to-pooler: TLS to the
    // real remote is terminated by that sidecar (INDEXER_UPSTREAM_SSLMODE),
    // so this URL should be plain (no sslmode=require) and the ssl option
    // below naturally no-ops for that hop.
    _g[slot] = attachRecycler(
      source,
      new Pool({
        connectionString: url,
        max: 8,
        idleTimeoutMillis: 30000,
        connectionTimeoutMillis,
        keepAlive: true,
        query_timeout: queryTimeoutMillis,
        maxLifetimeSeconds: 300,
        ssl: url.includes("sslmode=require")
          ? { rejectUnauthorized: false }
          : undefined,
      }),
    );
  }
  return _g[slot];
}

/** Sources in use, preferred first. The primary is always one of them. */
export function configuredIndexerSources(): IndexerSourceName[] {
  if (!process.env.INDEXER_SECONDARY_DATABASE_URL) return ["primary"];
  return process.env.INDEXER_PREFERRED_SOURCE === "secondary"
    ? ["secondary", "primary"]
    : ["primary", "secondary"];
}

const DEFAULT_FAILOVER_COOLDOWN_MS = 30_000;

function failoverCooldownMs(): number {
  const parsed = Number(process.env.INDEXER_FAILOVER_COOLDOWN_MS);
  return Number.isFinite(parsed) && parsed > 0
    ? Math.floor(parsed)
    : DEFAULT_FAILOVER_COOLDOWN_MS;
}

const DEFAULT_MAX_LAG_MS = 10 * 60_000;

// Unset or empty means the default; "0" turns the freshness check off.
function maxLagMs(): number {
  const raw = process.env.INDEXER_MAX_LAG_MS;
  if (!raw) return DEFAULT_MAX_LAG_MS;
  const parsed = Number(raw);
  return Number.isFinite(parsed) && parsed >= 0
    ? Math.floor(parsed)
    : DEFAULT_MAX_LAG_MS;
}

function sourceRuntime(source: IndexerSourceName): IndexerSourceRuntime {
  _g._indexerSourceRuntime ??= {
    primary: createSourceRuntime(),
    secondary: createSourceRuntime(),
  };
  return _g._indexerSourceRuntime[source];
}

function getFailoverPool(): IndexerFailoverPool {
  _g._indexerFailoverPool ??= new IndexerFailoverPool({
    sources: configuredIndexerSources,
    getPool,
    runtime: sourceRuntime,
    cooldownMs: failoverCooldownMs,
    maxLagMs,
    end: () =>
      Promise.all(Object.values(POOL_SLOT).map((slot) => _g[slot]?.end())),
  });
  return _g._indexerFailoverPool;
}

function getIndexer(): IndexerDb {
  _g._indexer ??= drizzle(getFailoverPool() as unknown as Pool, { schema });
  return _g._indexer;
}

/** Per-source failover state, for /api/health. */
export function getIndexerSourceStates(): IndexerSourceState[] {
  return getFailoverPool().states();
}

/** The source the next indexer read goes to first. */
export function getActiveIndexerSource(): IndexerSourceName {
  return getFailoverPool().activeSource();
}

/** Compares the sources' newest transfers if due; see IndexerFailoverPool.checkFreshness. */
export function checkIndexerFreshness(): Promise<void> {
  return getFailoverPool().checkFreshness();
}

/** `select 1` on one source, ignoring its cooldown; see IndexerFailoverPool.probe. */
export function probeIndexerSource(
  source: IndexerSourceName,
  timeoutMs: number,
): Promise<{ ok: true } | { ok: false; error: string }> {
  return getFailoverPool().probe(source, timeoutMs);
}

function poolProxy(resolve: () => IndexerFailoverPool): Pool {
  return new Proxy({} as Pool, {
    get(_, prop) {
      const pool = resolve();
      const value = Reflect.get(pool, prop);
      return typeof value === "function" ? value.bind(pool) : value;
    },
  });
}

// Proxy objects defer initialization to first use (request time, not import time),
// which prevents build failures when INDEXER_DATABASE_URL is absent from the build env.
//
// Both read the preferred indexer source and fail over to the other one.
export const indexerPool: Pool = poolProxy(getFailoverPool);

export const indexer: IndexerDb = new Proxy({} as IndexerDb, {
  get(_, prop) {
    return Reflect.get(getIndexer(), prop);
  },
});

// Our own indexer only (INDEXER_DATABASE_URL), never the secondary, whatever
// INDEXER_PREFERRED_SOURCE says: for reads only it answers correctly. Grid
// history is one — it remapped every Abstract grid craft to the crafter's
// Base wallet, while the old indexer keeps them under Abstract addresses, so
// there a Base wallet shows no grids from before the migration.
let primaryOnlyPool: IndexerFailoverPool | undefined;
function getPrimaryOnlyPool(): IndexerFailoverPool {
  primaryOnlyPool ??= getFailoverPool().pinnedTo("primary");
  return primaryOnlyPool;
}

export const primaryIndexerPool: Pool = poolProxy(getPrimaryOnlyPool);

let primaryOnlyIndexer: IndexerDb | undefined;
export const primaryIndexer: IndexerDb = new Proxy({} as IndexerDb, {
  get(_, prop) {
    primaryOnlyIndexer ??= drizzle(getPrimaryOnlyPool() as unknown as Pool, {
      schema,
    });
    return Reflect.get(primaryOnlyIndexer, prop);
  },
});

/** The secondary indexer alone, for the mirror sync's fallback. */
let secondaryOnlyIndexer: IndexerDb | undefined;
export const secondaryIndexer: IndexerDb = new Proxy({} as IndexerDb, {
  get(_, prop) {
    secondaryOnlyIndexer ??= drizzle(
      getFailoverPool().pinnedTo("secondary") as unknown as Pool,
      { schema },
    );
    return Reflect.get(secondaryOnlyIndexer, prop);
  },
});
