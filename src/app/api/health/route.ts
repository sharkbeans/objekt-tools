import net from "node:net";
import { NextResponse } from "next/server";
import { readCosmoLoginHealth } from "@/lib/cosmo/login-health";
import { indexerPool } from "@/lib/db/indexer";
import {
  getMirrorHealthSnapshot,
  isMirrorEnabled,
} from "@/lib/db/indexer-mirror";
import {
  getIndexerFallbackState,
  isApiFallbackEnabled,
} from "@/lib/indexer-fallback";
import { fetchObjektTopStatus } from "@/lib/objekt-top-api";
import { getCached } from "@/lib/server-cache";

export const dynamic = "force-dynamic";

type PoolStats = {
  total: number;
  idle: number;
  waiting: number;
};

function getIndexerPoolStats(): PoolStats | null {
  if (!process.env.INDEXER_DATABASE_URL) return null;
  return {
    total: indexerPool.totalCount,
    idle: indexerPool.idleCount,
    waiting: indexerPool.waitingCount,
  };
}

// Saturated = every client checked out and requests queueing. With the
// query_timeout backstop this self-heals within ~30s, so only sustained
// saturation (Docker healthcheck: 5 failures x 30s) marks the container
// unhealthy — the signature of the 2026-07-17 pool-exhaustion outage.
function isSaturated(stats: PoolStats | null): boolean {
  return stats !== null && stats.waiting > 0 && stats.idle === 0;
}

const PROBE_TIMEOUT_MS = 5000;

// Pool counters alone missed the 2026-07-18 outage: stuck clients showed
// total 8 / idle 0 / waiting 0 between requests, so isSaturated stayed false
// for ten hours. Only actually running a query proves the pool can serve one —
// and a probe failing with a checkout timeout trips the pool recycler even
// when no user traffic is arriving.
async function probeIndexer(): Promise<
  { ok: true } | { ok: false; error: string }
> {
  if (!process.env.INDEXER_DATABASE_URL) return { ok: true };
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    await Promise.race([
      indexerPool.query("select 1"),
      new Promise((_, reject) => {
        timer = setTimeout(
          () => reject(new Error("indexer probe timed out")),
          PROBE_TIMEOUT_MS,
        );
      }),
    ]);
    return { ok: true };
  } catch (error) {
    return {
      ok: false,
      error: error instanceof Error ? error.message : String(error),
    };
  } finally {
    if (timer) clearTimeout(timer);
  }
}

function dialTcp(host: string, port: number): Promise<"ok" | "unreachable"> {
  return new Promise((resolve) => {
    const socket = net.connect({ host, port });
    const finish = (result: "ok" | "unreachable") => {
      socket.destroy();
      resolve(result);
    };
    socket.setTimeout(2000, () => finish("unreachable"));
    socket.once("connect", () => finish("ok"));
    socket.once("error", () => finish("unreachable"));
  });
}

// When the pg probe fails, a raw TCP dial from inside this process's network
// namespace separates the two failure classes the counters can't: "the pool is
// wedged but the network is fine" (tcp ok) vs "this container can't reach the
// indexer at all" (tcp unreachable — pool recycling can't help, only a
// container restart resets the netns). Logged so the next incident is
// diagnosable after the fact.
async function probeIndexerTcp(): Promise<"ok" | "unreachable" | "skipped"> {
  const url = process.env.INDEXER_DATABASE_URL;
  if (!url) return "skipped";
  let host: string;
  let port: number;
  try {
    const parsed = new URL(url);
    host = parsed.hostname;
    port = Number(parsed.port || 5432);
  } catch {
    return "skipped";
  }
  return dialTcp(host, port);
}

// Independent of whatever INDEXER_DATABASE_URL points at (which, once the
// pgbouncer sidecar is cut over, is the local bouncer, not the remote). This
// dials the real remote indexer directly, so a failure can be split three
// ways: query through the configured target fails but app->target TCP is
// fine (misconfig/auth on the bouncer, or the bouncer->remote leg is broken)
// vs app->target TCP is also unreachable (that leg of the app's own netns is
// broken) vs this direct dial to the remote also fails (broader network
// issue, not specific to the bouncer). No-ops when INDEXER_UPSTREAM_HOST is
// unset — i.e. before the sidecar is cut over, or when it's never adopted.
async function probeIndexerUpstreamTcp(): Promise<
  "ok" | "unreachable" | "skipped"
> {
  const host = process.env.INDEXER_UPSTREAM_HOST;
  if (!host) return "skipped";
  const port = Number(process.env.INDEXER_UPSTREAM_PORT || 5432);
  return dialTcp(host, port);
}

// While the indexer is unreachable, owner reads are served from objekt.top's
// public API (indexer-fallback.ts). If that API answers, the app is serving
// its data and must stay "healthy": the autoheal watcher restarts unhealthy
// containers, and a restart can't fix a remote that refuses connections. A
// container whose own network is broken can't reach objekt.top either, so it
// still goes unhealthy and gets restarted.
async function probeApiFallback(): Promise<
  { ok: true; behind: boolean | null } | { ok: false; error: string }
> {
  try {
    return await getCached("health:objekt-top-status", 30_000, async () => {
      const status = await fetchObjektTopStatus();
      return { ok: true as const, behind: status.database?.behind ?? null };
    });
  } catch (error) {
    return {
      ok: false,
      error: error instanceof Error ? error.message : String(error),
    };
  }
}

export async function GET() {
  const probe = await probeIndexer();
  const tcp = probe.ok ? undefined : await probeIndexerTcp();
  const upstreamTcp = probe.ok ? undefined : await probeIndexerUpstreamTcp();
  if (!probe.ok) {
    console.error(
      `Indexer probe failed (${probe.error}); raw TCP to indexer: ${tcp}; raw TCP to upstream: ${upstreamTcp}`,
    );
  }
  const indexerStats = getIndexerPoolStats();
  const saturated = isSaturated(indexerStats);

  let mirror: unknown;
  if (isMirrorEnabled()) {
    try {
      mirror = await getMirrorHealthSnapshot();
    } catch (error) {
      console.error("Mirror health check failed:", error);
      mirror = "error";
    }
  }

  const apiFallback =
    !probe.ok && isApiFallbackEnabled() ? await probeApiFallback() : undefined;

  // Reported, never counted against `ok`: the autoheal watcher restarts
  // unhealthy containers, and a restart can't revive a dead Cosmo login. The
  // check that writes this DMs the admin instead.
  const cosmoLogin = await readCosmoLoginHealth().catch(() => "error" as const);

  const ok = !saturated && (probe.ok || apiFallback?.ok === true);
  return NextResponse.json(
    {
      ok,
      source: probe.ok
        ? "indexer"
        : apiFallback?.ok
          ? "objekt-top-api"
          : "unavailable",
      indexerProbe: probe,
      ...(apiFallback !== undefined
        ? {
            apiFallback: {
              ...apiFallback,
              ...getIndexerFallbackState(),
            },
          }
        : {}),
      ...(tcp !== undefined ? { indexerTcp: tcp } : {}),
      ...(upstreamTcp !== undefined && upstreamTcp !== "skipped"
        ? { indexerUpstreamTcp: upstreamTcp }
        : {}),
      ...(indexerStats ? { indexerPool: indexerStats } : {}),
      ...(mirror !== undefined ? { mirror } : {}),
      ...(cosmoLogin !== null ? { cosmoLogin } : {}),
    },
    { status: ok ? 200 : 503 },
  );
}
