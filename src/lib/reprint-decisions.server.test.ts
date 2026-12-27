import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { isMissingTable } from "@/lib/reprint-decisions.server";

const pgError = (code: string) => Object.assign(new Error("pg"), { code });

describe("isMissingTable", () => {
  it("sees through drizzle's wrapper", () => {
    assert.equal(isMissingTable(pgError("42P01")), true);
    assert.equal(
      isMissingTable(new Error("Failed query", { cause: pgError("42P01") })),
      true,
    );
  });

  it("is only about the table", () => {
    assert.equal(isMissingTable(pgError("42703")), false);
    assert.equal(isMissingTable(new Error("connect ECONNREFUSED")), false);
    assert.equal(isMissingTable("42P01"), false);
  });
});
