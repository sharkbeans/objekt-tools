import { eq } from "drizzle-orm";
import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import { HuntingChip } from "@/components/progress/hunting-chip";
import { ProgressOverviewContent } from "@/components/progress/progress-overview-content";
import { getSession } from "@/lib/auth-server";
import type { EmbedCard } from "@/lib/collection-embed";
import { resolveNickname } from "@/lib/cosmo/resolve-nickname";
import { db } from "@/lib/db";
import { cosmoAccount } from "@/lib/db/schema";
import { countSavedHunts } from "@/lib/hunts/saved-hunts";
import { decodeRouteParam } from "@/lib/route-params";
import { sectionAbsoluteUrl, sectionHref } from "@/lib/sections";

export async function generateMetadata({
  params,
  searchParams,
}: {
  params: Promise<{ nickname: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}): Promise<Metadata> {
  const nickname = decodeRouteParam((await params).nickname);
  const { view } = await searchParams;
  // What the link is about, so what its preview shows: /@nick/value the
  // value, /@nick/grids the grids, and plain /@nick both.
  const card: EmbedCard =
    view === "value" ? "value" : view === "progress" ? "progress" : "both";
  const { title, description } = {
    value: {
      title: `${nickname}'s Collection Value | objekt.my`,
      description: `See what ${nickname}'s Cosmo objekts are worth.`,
    },
    progress: {
      title: `${nickname}'s Collection Progress | objekt.my`,
      description: `View ${nickname}'s Cosmo collection progress and grids.`,
    },
    both: {
      title: `${nickname}'s Collection | objekt.my`,
      description: `View ${nickname}'s Cosmo collection progress, grids and value.`,
    },
  }[card];
  const basePath = `/collection/${encodeURIComponent(nickname)}`;
  const canonical = sectionAbsoluteUrl(basePath);
  const url = sectionAbsoluteUrl(
    card === "both" ? basePath : `${basePath}?view=${card}`,
  );

  // URL only — no progress/DB/Cosmo work here. The OG route fetches and caches
  // its own data on the request Discord/etc. makes for the image, not on every
  // page navigation. Same split the [member] page uses.
  const ogImage = {
    url: sectionAbsoluteUrl(`${basePath}/og?card=${card}`),
    width: 1200,
    height: 630,
    type: "image/png",
  };

  return {
    title,
    description,
    alternates: { canonical },
    openGraph: {
      title,
      description,
      url,
      images: [ogImage],
    },
    twitter: {
      card: "summary_large_image",
      title,
      description,
      images: [ogImage],
    },
  };
}

export default async function ProgressNicknamePage({
  params,
  searchParams,
}: {
  params: Promise<{ nickname: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const nickname = decodeRouteParam((await params).nickname);
  const resolved = await resolveNickname(nickname);
  if (!resolved) notFound();

  if (resolved.nickname !== nickname) {
    const query = new URLSearchParams();
    for (const [key, value] of Object.entries(await searchParams)) {
      if (Array.isArray(value)) {
        for (const item of value) query.append(key, item);
      } else if (value !== undefined) {
        query.append(key, value);
      }
    }
    const qs = query.toString();
    redirect(
      sectionHref(
        `/collection/${encodeURIComponent(resolved.nickname)}${qs ? `?${qs}` : ""}`,
        { currentSection: "collect" },
      ),
    );
  }

  const session = await getSession();

  let huntCount = 0;
  if (session) {
    const linked = await db.query.cosmoAccount.findFirst({
      where: eq(cosmoAccount.userId, session.user.id),
      columns: { nickname: true },
    });
    // The owner, on their own page: point back at the hunts they saved.
    if (linked?.nickname?.toLowerCase() === resolved.nickname.toLowerCase())
      huntCount = await countSavedHunts(session.user.id);
  }

  return (
    <div className="mx-auto w-full max-w-[96rem] px-2 py-4 space-y-6 sm:px-4 sm:py-6">
      {huntCount > 0 && (
        <div className="flex justify-end">
          <HuntingChip count={huntCount} />
        </div>
      )}
      <ProgressOverviewContent
        key={resolved.address}
        nickname={resolved.nickname}
        address={resolved.address}
      />
    </div>
  );
}
