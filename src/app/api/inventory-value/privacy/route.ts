import { type NextRequest, NextResponse } from "next/server";
import { getSession } from "@/lib/auth-server";
import { isRateLimited } from "@/lib/rate-limit";
import { setValueHidden } from "@/lib/value-privacy.server";

export const dynamic = "force-dynamic";

// PUT /api/inventory-value/privacy  { hidden: boolean }
// Hides what your collection is worth from everyone else, or shows it again.
// For whoever is signed in, on the Cosmo account they linked.
export async function PUT(request: NextRequest) {
  const session = await getSession();
  if (!session) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  if (
    await isRateLimited(`rate-limit:value-privacy:${session.user.id}`, 30, 60)
  ) {
    return NextResponse.json(
      { error: "Too many requests. Try again later." },
      { status: 429 },
    );
  }
  const body = (await request.json().catch(() => null)) as {
    hidden?: unknown;
  } | null;
  if (typeof body?.hidden !== "boolean") {
    return NextResponse.json({ error: "Bad request" }, { status: 400 });
  }
  if (!(await setValueHidden(session.user.id, body.hidden))) {
    return NextResponse.json(
      { error: "Link your Cosmo account first" },
      { status: 403 },
    );
  }
  return NextResponse.json({ hidden: body.hidden });
}
