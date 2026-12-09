// Failover between two indexer databases with the same schema: our own Base
// indexer (INDEXER_DATABASE_URL, "primary") and the old shared indexer
// (INDEXER_SECONDARY_DATABASE_URL, "secondary"). Every query goes to the
// preferred source; if that source can't answer (connection refused, dead
// socket, timeout), the same query is retried on the other one, and the
// failed source is skipped for a cooldown so an outage costs one failed
// attempt per cooldown rather than one per query.
//
// A source can also answer but fall behind (a stalled indexer still accepts
// connections). About once a minute each source's newest transfer is
// compared; one more than maxLagMs behind the other is tried after it until
// it has caught up.
//
// Sits under drizzle as its pool, like MirrorFallbackPool, so every reader of
// `indexer` / `indexerPool` gets failover without knowing about it.

export type IndexerSourceName = "primary" | "secondary";

export type IndexerSourceRuntime = {
  /** Skip this source until then. 0 once it has answered again. */
  downUntilMs: number;
  lastFailureAtMs: number | null;
  lastFailureReason: string | null;
  /** Whether objekt.serial_estimated exists; null until a query needs it. */
  hasSerialEstimated: boolean | null;
  /** The newest transfer at the last freshness check that reached it. */
  newestTransferAtMs: number | null;
  /** Too far behind the other source: tried after it while both answer. */
  behind: boolean;
};

export function createSourceRuntime(): IndexerSourceRuntime {
  return {
    downUntilMs: 0,
    lastFailureAtMs: null,
    lastFailureReason: null,
    hasSerialEstimated: null,
    newestTransferAtMs: null,
    behind: false,
  };
}

type PoolLike = {
  query: (...args: unknown[]) => Promise<unknown> | undefined;
  connect: (...args: unknown[]) => Promise<unknown> | undefined;
  totalCount?: number;
  idleCount?: number;
  waitingCount?: number;
};

type QueryCallback = (error: Error | null, result?: unknown) => void;

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

// SQLSTATE classes where the server can't serve anyone right now: connection
// exception (08), bad credentials (28), missing database (3D), out of
// resources such as too many connections (53), shutting down or starting up
// (57P0x), system error (58). Any other server error (syntax, missing column,
// bad input, statement timeout) is the query's fault and would fail the same
// way on the other source.
const SOURCE_DOWN_SQLSTATE = /^(08|28|3D|53|57P0|58)/;

/** True when `error` means the source can't answer, not that the query is bad. */
export function isSourceDownError(error: unknown): boolean {
  const sqlState =
    error instanceof Error &&
    typeof (error as { severity?: unknown }).severity === "string"
      ? (error as { code?: unknown }).code
      : undefined;
  // No server reply at all (refused, reset, DNS, TLS, pg's connect or read
  // timeout): the source is unreachable.
  if (typeof sqlState !== "string") return true;
  return SOURCE_DOWN_SQLSTATE.test(sqlState);
}

// The old shared indexer has no objekt.serial_estimated. There a new Base mint
// has serial 0, since COSMO publishes no serial, which is exactly what
// serial_estimated flags on ours (along with a few old tokens also at 0). So
// on a source without the column it is read as `serial <= 0`. Matches both
// ways drizzle renders objekts.serialEstimated: qualified in where, order by
// and joined selects, bare in a single-table select list.
const SERIAL_ESTIMATED_COLUMN = /("objekt"\.)?"serial_estimated"/g;

export function deriveSerialEstimated(text: string): string {
  return text.replace(
    SERIAL_ESTIMATED_COLUMN,
    (_match, table: string | undefined) => `(${table ?? ""}"serial" <= 0)`,
  );
}

// Both indexers index transfer.timestamp, so this is one index lookup. Ours
// keeps only some transfers, but new mints among them arrive every few
// seconds, so its newest is as current as the old indexer's full ledger.
const NEWEST_TRANSFER_SQL = "select max(timestamp) as newest from transfer";

export const FRESHNESS_CHECK_INTERVAL_MS = 60_000;
const FRESHNESS_CHECK_TIMEOUT_MS = 5_000;

function formatLag(ms: number): string {
  const minutes = Math.round(ms / 60_000);
  return minutes >= 120 ? `${Math.round(minutes / 60)}h` : `${minutes}min`;
}

const SERIAL_ESTIMATED_PROBE = `
  select exists (
    select 1 from information_schema.columns
    where table_schema = current_schema()
      and table_name = 'objekt'
      and column_name = 'serial_estimated'
  ) as present
`;

// pg accepts query(text, ...) or query(config, ...). A Submittable (a
// pg-cursor or Query instance) is left alone.
function queryText(arg: unknown): string | null {
  if (typeof arg === "string") return arg;
  if (
    arg &&
    typeof arg === "object" &&
    typeof (arg as { text?: unknown }).text === "string" &&
    typeof (arg as { submit?: unknown }).submit !== "function"
  ) {
    return (arg as { text: string }).text;
  }
  return null;
}

function withQueryText(arg: unknown, text: string): unknown {
  return typeof arg === "string" ? text : { ...(arg as object), text };
}

function withTimeout<T>(
  promise: Promise<T>,
  ms: number,
  message: string,
): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  return Promise.race([
    promise,
    new Promise<never>((_, reject) => {
      timer = setTimeout(() => reject(new Error(message)), ms);
    }),
  ]).finally(() => clearTimeout(timer));
}

export type IndexerFailoverOptions = {
  /** Sources to use, preferred first. Never empty. */
  sources: () => IndexerSourceName[];
  getPool: (source: IndexerSourceName) => PoolLike;
  runtime: (source: IndexerSourceName) => IndexerSourceRuntime;
  cooldownMs: () => number;
  /**
   * How far a source may fall behind the other before reads prefer the
   * other. It counts as caught up again within half that. 0 turns the
   * freshness check off.
   */
  maxLagMs: () => number;
  /** Ends every pool that has been created. */
  end?: () => Promise<unknown>;
  now?: () => number;
  log?: (message: string) => void;
};

export type IndexerSourceState = {
  source: IndexerSourceName;
  preferred: boolean;
  down: boolean;
  downUntil: string | null;
  lastFailureAt: string | null;
  lastFailureReason: string | null;
  serialEstimated: "column" | "derived" | "unknown";
  newestTransferAt: string | null;
  /** Behind the freshest source, as of the last freshness check. */
  lagSeconds: number | null;
  behind: boolean;
};

export class IndexerFailoverPool {
  private readonly now: () => number;
  private readonly log: (message: string) => void;
  private lastFreshnessCheckAtMs = Number.NEGATIVE_INFINITY;
  private freshnessCheck: Promise<void> | null = null;

  constructor(private readonly options: IndexerFailoverOptions) {
    this.now = options.now ?? Date.now;
    this.log = options.log ?? ((message) => console.warn(message));
  }

  /**
   * The same sources and failure state, restricted to `source`: for reads
   * that only one indexer answers correctly. Failures still take it out of
   * rotation for everyone else.
   */
  pinnedTo(source: IndexerSourceName): IndexerFailoverPool {
    return new IndexerFailoverPool({
      ...this.options,
      sources: () => [source],
    });
  }

  /**
   * Sources in the order to try: those answering and current first
   * (preferred first), then those answering but behind, then those cooling
   * down. A down source is still tried last rather than never, so a stale
   * failure can't refuse a query outright.
   */
  order(): IndexerSourceName[] {
    const now = this.now();
    const sources = this.options.sources();
    const isDown = (source: IndexerSourceName) =>
      this.options.runtime(source).downUntilMs > now;
    const isBehind = (source: IndexerSourceName) =>
      this.options.runtime(source).behind;
    return [
      ...sources.filter((source) => !isDown(source) && !isBehind(source)),
      ...sources.filter((source) => !isDown(source) && isBehind(source)),
      ...sources.filter(isDown),
    ];
  }

  /** The source the next query goes to first. */
  activeSource(): IndexerSourceName {
    return this.order()[0];
  }

  get totalCount(): number {
    return this.options.getPool(this.activeSource()).totalCount ?? 0;
  }

  get idleCount(): number {
    return this.options.getPool(this.activeSource()).idleCount ?? 0;
  }

  get waitingCount(): number {
    return this.options.getPool(this.activeSource()).waitingCount ?? 0;
  }

  query(...args: unknown[]): Promise<unknown> | undefined {
    const callback =
      typeof args.at(-1) === "function"
        ? (args.pop() as QueryCallback)
        : undefined;
    const promise = this.queryInternal(args);
    if (!callback) return promise;
    void promise.then(
      (result) => callback(null, result),
      (error) =>
        callback(error instanceof Error ? error : new Error(String(error))),
    );
    return undefined;
  }

  /**
   * A client from the first source that hands one out. Queries on it go
   * straight to that source: no retry elsewhere and no serial_estimated
   * rewrite, which is fine for the transactions drizzle uses it for (the
   * indexer is read-only, so there are none today).
   */
  async connect(): Promise<unknown> {
    let lastError: unknown;
    for (const source of this.order()) {
      try {
        const client = await this.options.getPool(source).connect();
        this.markUp(source);
        return client;
      } catch (error) {
        if (!isSourceDownError(error)) throw error;
        this.markDown(source, error);
        lastError = error;
      }
    }
    throw lastError;
  }

  async end(): Promise<void> {
    await this.options.end?.();
  }

  /**
   * Runs `select 1` on one source regardless of its cooldown. A success puts
   * it straight back in rotation, so the health check doubles as a recovery
   * probe.
   */
  async probe(
    source: IndexerSourceName,
    timeoutMs: number,
  ): Promise<{ ok: true } | { ok: false; error: string }> {
    try {
      await withTimeout(
        Promise.resolve(this.options.getPool(source).query("select 1")),
        timeoutMs,
        `indexer ${source} probe timed out`,
      );
      this.markUp(source);
      return { ok: true };
    } catch (error) {
      if (isSourceDownError(error)) this.markDown(source, error);
      return { ok: false, error: errorMessage(error) };
    }
  }

  /**
   * Compares each source's newest transfer, at most once per
   * FRESHNESS_CHECK_INTERVAL_MS; concurrent callers share the run. Queries
   * start it in the background, and the health check awaits it. A no-op with
   * a single source or with maxLagMs at 0.
   */
  checkFreshness(): Promise<void> {
    const sources = this.options.sources();
    if (sources.length < 2 || this.options.maxLagMs() <= 0) {
      return Promise.resolve();
    }
    if (this.freshnessCheck) return this.freshnessCheck;
    const now = this.now();
    if (now - this.lastFreshnessCheckAtMs < FRESHNESS_CHECK_INTERVAL_MS) {
      return Promise.resolve();
    }
    this.lastFreshnessCheckAtMs = now;
    this.freshnessCheck = this.runFreshnessCheck(sources).finally(() => {
      this.freshnessCheck = null;
    });
    return this.freshnessCheck;
  }

  states(): IndexerSourceState[] {
    const now = this.now();
    const iso = (ms: number | null) => (ms ? new Date(ms).toISOString() : null);
    const sources = this.options.sources();
    const newest = sources.flatMap((source) => {
      const at = this.options.runtime(source).newestTransferAtMs;
      return at === null ? [] : [at];
    });
    const freshest = newest.length > 0 ? Math.max(...newest) : null;
    return sources.map((source) => {
      const runtime = this.options.runtime(source);
      const down = runtime.downUntilMs > now;
      return {
        source,
        preferred: source === sources[0],
        down,
        downUntil: down ? iso(runtime.downUntilMs) : null,
        lastFailureAt: iso(runtime.lastFailureAtMs),
        lastFailureReason: runtime.lastFailureReason,
        serialEstimated:
          runtime.hasSerialEstimated === null
            ? "unknown"
            : runtime.hasSerialEstimated
              ? "column"
              : "derived",
        newestTransferAt: iso(runtime.newestTransferAtMs),
        lagSeconds:
          freshest === null || runtime.newestTransferAtMs === null
            ? null
            : Math.round((freshest - runtime.newestTransferAtMs) / 1000),
        behind: runtime.behind,
      };
    });
  }

  private async runFreshnessCheck(sources: IndexerSourceName[]): Promise<void> {
    const newest = await Promise.all(
      sources.map(async (source) => {
        try {
          const result = (await withTimeout(
            Promise.resolve(
              this.options.getPool(source).query(NEWEST_TRANSFER_SQL),
            ),
            FRESHNESS_CHECK_TIMEOUT_MS,
            `indexer ${source} freshness check timed out`,
          )) as { rows: Array<{ newest: Date | string | null }> };
          const value = result.rows[0]?.newest;
          const at = value ? new Date(value).getTime() : null;
          this.options.runtime(source).newestTransferAtMs = at;
          return at;
        } catch (error) {
          if (isSourceDownError(error)) this.markDown(source, error);
          else {
            this.log(
              `Indexer ${source} freshness check failed: ${errorMessage(error)}`,
            );
          }
          return null;
        }
      }),
    );

    // A source that didn't answer keeps its previous verdict: there's
    // nothing to compare it with.
    if (newest.some((at) => at === null)) return;
    const freshestAt = Math.max(...(newest as number[]));
    const freshest = sources[newest.indexOf(freshestAt)];
    const maxLagMs = this.options.maxLagMs();
    sources.forEach((source, i) => {
      const runtime = this.options.runtime(source);
      const lagMs = freshestAt - (newest[i] as number);
      if (!runtime.behind && lagMs > maxLagMs) {
        runtime.behind = true;
        this.log(
          `Indexer ${source} is ${formatLag(lagMs)} behind ${freshest}; reading from ${freshest} until it catches up`,
        );
      } else if (runtime.behind && lagMs <= maxLagMs / 2) {
        runtime.behind = false;
        this.log(
          `Indexer ${source} has caught up (${formatLag(lagMs)} behind ${freshest})`,
        );
      }
    });
  }

  private async queryInternal(args: unknown[]): Promise<unknown> {
    // Never awaited: a query doesn't wait for the comparison.
    void this.checkFreshness().catch((error) =>
      this.log(`Indexer freshness check failed: ${errorMessage(error)}`),
    );
    let lastError: unknown;
    for (const source of this.order()) {
      try {
        const result = await this.runOn(source, args);
        this.markUp(source);
        return result;
      } catch (error) {
        if (!isSourceDownError(error)) throw error;
        this.markDown(source, error);
        lastError = error;
      }
    }
    throw lastError;
  }

  private async runOn(
    source: IndexerSourceName,
    args: unknown[],
  ): Promise<unknown> {
    const pool = this.options.getPool(source);
    const text = queryText(args[0]);
    if (
      text?.includes("serial_estimated") &&
      !(await this.hasSerialEstimated(source, pool))
    ) {
      return pool.query(
        withQueryText(args[0], deriveSerialEstimated(text)),
        ...args.slice(1),
      );
    }
    return pool.query(...args);
  }

  private async hasSerialEstimated(
    source: IndexerSourceName,
    pool: PoolLike,
  ): Promise<boolean> {
    const runtime = this.options.runtime(source);
    if (runtime.hasSerialEstimated === null) {
      const result = (await pool.query(SERIAL_ESTIMATED_PROBE)) as {
        rows: Array<{ present: boolean }>;
      };
      runtime.hasSerialEstimated = result.rows[0]?.present === true;
    }
    return runtime.hasSerialEstimated;
  }

  private markUp(source: IndexerSourceName): void {
    const runtime = this.options.runtime(source);
    if (runtime.downUntilMs === 0) return;
    runtime.downUntilMs = 0;
    this.log(`Indexer ${source} is answering again`);
  }

  private markDown(source: IndexerSourceName, error: unknown): void {
    const runtime = this.options.runtime(source);
    const now = this.now();
    const alreadyDown = runtime.downUntilMs > now;
    const cooldownMs = this.options.cooldownMs();
    runtime.downUntilMs = now + cooldownMs;
    runtime.lastFailureAtMs = now;
    runtime.lastFailureReason = errorMessage(error);
    if (alreadyDown) return;

    const other = this.options
      .sources()
      .find(
        (name) =>
          name !== source && this.options.runtime(name).downUntilMs <= now,
      );
    this.log(
      `Indexer ${source} failed (${runtime.lastFailureReason}); ${
        other ? `reading from ${other}` : "no other indexer to read from"
      } for ${cooldownMs / 1000}s`,
    );
  }
}
