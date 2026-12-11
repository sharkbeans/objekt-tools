// Who may see what a collection is worth. Anyone, unless its owner hid it,
// which takes an objekt.my account linked to that Cosmo account: the choice
// is saved on the link, so unlinking shows the value again.

import { eq } from "drizzle-orm";
import { getSession } from "@/lib/auth-server";
import { db } from "@/lib/db";
import { cosmoAccount } from "@/lib/db/schema";

/** Whether `userId` (null when signed out) may see the value at `address`. */
export async function canSeeValue(
  address: string,
  userId: string | null,
): Promise<boolean> {
  const account = await db.query.cosmoAccount.findFirst({
    where: eq(cosmoAccount.address, address.toLowerCase()),
    columns: { userId: true, hideValue: true },
  });
  return !account?.hideValue || account.userId === userId;
}

/** The same, for whoever is making the request. */
export async function viewerCanSeeValue(address: string): Promise<boolean> {
  const session = await getSession();
  return canSeeValue(address, session?.user.id ?? null);
}

/** Hides or shows the user's own value. False without a linked account. */
export async function setValueHidden(
  userId: string,
  hidden: boolean,
): Promise<boolean> {
  const rows = await db
    .update(cosmoAccount)
    .set({ hideValue: hidden })
    .where(eq(cosmoAccount.userId, userId))
    .returning({ id: cosmoAccount.id });
  return rows.length > 0;
}
