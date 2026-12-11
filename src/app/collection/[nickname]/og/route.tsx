import { ImageResponse } from "next/og";
import type { NextRequest } from "next/server";
import {
  CollectionEmbed,
  type EmbedProgress,
  type EmbedValue,
  loadEmbedProgress,
  loadEmbedValue,
} from "@/lib/collection-embed";
import {
  resolveNickname,
  validateNickname,
} from "@/lib/cosmo/resolve-nickname";
import { inventoryValueRateLimit } from "@/lib/inventory-value-rate-limit";
import { decodeRouteParam } from "@/lib/route-params";
import { SHARE_CARD_SIZE, shareCardFonts } from "@/lib/share-card";

export const runtime = "nodejs";

// ?card=value or ?card=progress draws one; anything else, both side by side.
export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ nickname: string }> },
) {
  const nickname = decodeRouteParam((await params).nickname);
  const card = request.nextUrl.searchParams.get("card");

  // A bad nickname or a Cosmo outage still has to produce an image — Discord
  // caches a failed fetch, so returning 404/500 here would poison the embed
  // for that URL long after the outage ends.
  let displayName = nickname;
  let value: EmbedValue | null = null;
  let progress: EmbedProgress | null = null;
  if (validateNickname(nickname)) {
    try {
      const resolved = await resolveNickname(nickname);
      if (resolved) {
        displayName = resolved.nickname;
        const { address } = resolved;
        // Either can fail without taking the other down with it.
        [value, progress] = await Promise.all([
          card === "progress"
            ? null
            : valueFor(request, displayName, address).catch(() => null),
          card === "value"
            ? null
            : loadEmbedProgress(address).catch(() => null),
        ]);
      }
    } catch {
      // Fall through to the nameplate-only card.
    }
  }

  return new ImageResponse(
    <CollectionEmbed
      nickname={displayName}
      value={value}
      progress={progress}
    />,
    {
      ...SHARE_CARD_SIZE,
      fonts: shareCardFonts(),
      headers: {
        // A value may be hidden at any time, and a missing one is usually
        // there the next time round, so neither is kept for long.
        "Cache-Control":
          card === "progress" && progress
            ? "public, max-age=300"
            : "public, max-age=60",
      },
    },
  );
}

async function valueFor(
  request: NextRequest,
  nickname: string,
  address: string,
): Promise<EmbedValue | null> {
  if (await inventoryValueRateLimit(request, "wallet")) return null;
  return loadEmbedValue(nickname, address);
}
