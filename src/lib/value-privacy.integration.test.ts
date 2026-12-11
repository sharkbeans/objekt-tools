import assert from "node:assert/strict";
import { after, before, beforeEach, describe, it } from "node:test";
import { createCosmoAccount, createUser } from "@/test/fixtures";
import {
  hasTestDb,
  migrateAppDb,
  resetDb,
  setupTestEnv,
  teardown,
} from "@/test/harness";

describe("value privacy (integration)", {
  skip: !hasTestDb && "TEST_DATABASE_URL not set",
}, () => {
  let privacy: typeof import("@/lib/value-privacy.server");

  before(async () => {
    setupTestEnv();
    await migrateAppDb();
    privacy = await import("@/lib/value-privacy.server");
  });
  after(teardown);
  beforeEach(resetDb);

  it("shows everyone's value until they hide it", async () => {
    const owner = await createUser();
    const { address } = await createCosmoAccount(owner.id);
    assert.equal(await privacy.canSeeValue(address, null), true);
    // A wallet nobody linked.
    assert.equal(await privacy.canSeeValue("0xnobody", null), true);
  });

  it("shows a hidden one to its owner only", async () => {
    const owner = await createUser();
    const other = await createUser();
    const { address } = await createCosmoAccount(owner.id);
    await createCosmoAccount(other.id);
    assert.equal(await privacy.setValueHidden(owner.id, true), true);
    assert.equal(await privacy.canSeeValue(address, owner.id), true);
    assert.equal(await privacy.canSeeValue(address, other.id), false);
    assert.equal(await privacy.canSeeValue(address, null), false);
    // However the address is written.
    assert.equal(
      await privacy.canSeeValue(`0x${address.slice(2).toUpperCase()}`, null),
      false,
    );
    await privacy.setValueHidden(owner.id, false);
    assert.equal(await privacy.canSeeValue(address, null), true);
  });

  it("hides only the user's own", async () => {
    const owner = await createUser();
    const other = await createUser();
    const { address } = await createCosmoAccount(owner.id);
    await createCosmoAccount(other.id);
    await privacy.setValueHidden(other.id, true);
    assert.equal(await privacy.canSeeValue(address, null), true);
  });

  it("needs a linked Cosmo account", async () => {
    const user = await createUser();
    assert.equal(await privacy.setValueHidden(user.id, true), false);
  });
});
