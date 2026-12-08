import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it } from "node:test";
import { and } from "drizzle-orm";
import { PgDialect } from "drizzle-orm/pg-core";
import {
  isIndexerBypassed,
  markIndexerFailed,
  resetIndexerFallbackForTests,
} from "@/lib/indexer-fallback";
import { buildInventoryConditions } from "@/lib/indexer-owned-objekts";
import { IndexerUnavailableError, readIndexer } from "@/lib/owned-objekt-list";

const originalUrl = process.env.INDEXER_DATABASE_URL;

describe("readIndexer", () => {
  beforeEach(() => {
    resetIndexerFallbackForTests();
    process.env.INDEXER_DATABASE_URL = "postgres://test@localhost/indexer";
  });

  afterEach(() => {
    resetIndexerFallbackForTests();
    if (originalUrl === undefined) delete process.env.INDEXER_DATABASE_URL;
    else process.env.INDEXER_DATABASE_URL = originalUrl;
  });

  it("returns the indexer result", async () => {
    assert.equal(await readIndexer("test", async () => 42), 42);
    assert.equal(isIndexerBypassed(), false);
  });

  it("turns a failure into IndexerUnavailableError and trips the cooldown", async () => {
    const cause = new Error("connect ECONNREFUSED 1.2.3.4:5432");
    await assert.rejects(
      readIndexer("test", async () => {
        throw cause;
      }),
      (error: unknown) =>
        error instanceof IndexerUnavailableError && error.cause === cause,
    );
    assert.equal(isIndexerBypassed(), true);
  });

  it("fails fast without querying while the indexer is in its cooldown", async () => {
    markIndexerFailed(new Error("earlier failure"));
    let ran = false;
    await assert.rejects(
      readIndexer("test", async () => {
        ran = true;
        return 1;
      }),
      IndexerUnavailableError,
    );
    assert.equal(ran, false);
  });

  it("fails without querying when no indexer is configured", async () => {
    delete process.env.INDEXER_DATABASE_URL;
    let ran = false;
    await assert.rejects(
      readIndexer("test", async () => {
        ran = true;
        return 1;
      }),
      IndexerUnavailableError,
    );
    assert.equal(ran, false);
  });
});

describe("buildInventoryConditions", () => {
  const dialect = new PgDialect();
  function render(transferable?: boolean | null) {
    const conditions = buildInventoryConditions(
      "0xabc",
      {},
      transferable === undefined ? undefined : { transferable },
    );
    const where = and(...conditions);
    assert.ok(where);
    return dialect.sqlToQuery(where);
  }

  it("still limits the trade inventory to transferable objekts by default", () => {
    const query = render();
    assert.match(query.sql, /"objekt"\."transferable" = \$2/);
    assert.deepEqual(query.params, ["0xabc", true]);
  });

  it("lists every owned objekt when transferable is null", () => {
    const query = render(null);
    assert.doesNotMatch(query.sql, /transferable/);
    assert.deepEqual(query.params, ["0xabc"]);
  });

  it("lists only locked objekts when transferable is false", () => {
    assert.deepEqual(render(false).params, ["0xabc", false]);
  });
});
