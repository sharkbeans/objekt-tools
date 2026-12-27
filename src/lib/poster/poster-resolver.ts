import type { ObjektEntry } from "@/lib/cosmo/types";
import type { ParsedItem } from "@/lib/paste-parser";
import {
  collectionCode,
  isReprint,
  slotNumber,
  variantLetter,
} from "@/lib/reprint";

export interface ResolvedPosterItem {
  parsed: ParsedItem;
  entry: ObjektEntry | null;
  imageUrl: string | null;
  error?: string;
}

async function searchObjekts(
  params: URLSearchParams,
): Promise<(ObjektEntry & { frontImage?: string })[]> {
  const res = await fetch(`/api/objekts/search?${params.toString()}`);
  if (!res.ok) return [];
  const data = await res.json();
  return data.results ?? [];
}

/**
 * Resolve parsed items against the search API to get thumbnail images.
 * Works for both haves and wants — no ownership validation needed for poster.
 */
export async function resolveForPoster(
  items: ParsedItem[],
): Promise<ResolvedPosterItem[]> {
  if (items.length === 0) return [];

  const resolvedFreeform = new Map<ParsedItem, ResolvedPosterItem>();
  for (const item of items) {
    if (item.freeform) {
      resolvedFreeform.set(item, { parsed: item, entry: null, imageUrl: null });
    }
  }

  // Deduplicate by season|collectionNo|member|onOffline
  const keyMap = new Map<string, ParsedItem[]>();
  for (const item of items) {
    if (item.freeform) continue;
    const key = `${item.season}|${item.collectionNo}|${item.member ?? ""}|${item.onOffline ?? ""}`;
    const group = keyMap.get(key) ?? [];
    group.push(item);
    keyMap.set(key, group);
  }

  // Search in parallel
  const searchResults = new Map<
    string,
    (ObjektEntry & { frontImage?: string })[]
  >();
  await Promise.all(
    [...keyMap.entries()].map(async ([key, group]) => {
      const first = group[0];
      const params = new URLSearchParams();
      params.append("season", first.season);
      // By number alone, so a reprint is found however its number is spelled;
      // the exact match below tells it from the original.
      params.append("q", slotNumber(first.collectionNo));
      if (first.member) params.append("member", first.member);
      // Don't filter by on_offline in the search — get all variants and pick the right one below
      const results = await searchObjekts(params);
      searchResults.set(key, results);
    }),
  );

  // Map each original item to its resolved entry
  return items.map((item) => {
    const freeform = resolvedFreeform.get(item);
    if (freeform) return freeform;

    const key = `${item.season}|${item.collectionNo}|${item.member ?? ""}|${item.onOffline ?? ""}`;
    const results = searchResults.get(key) ?? [];

    // Filter to exact collectionNo match; if onOffline was specified, require that variant
    const matches = results.filter((r) => {
      if (collectionCode(r) !== item.collectionNo) return false;
      const suffix = variantLetter(r.collectionNo);
      // A reprint may carry no A/Z letter, so there is nothing to require.
      if (item.onOffline && (suffix || !isReprint(r))) {
        const rOnOffline =
          suffix === "a" ? "online" : suffix === "z" ? "offline" : null;
        return rOnOffline === item.onOffline;
      }
      return true;
    });

    if (matches.length === 0) {
      return {
        parsed: item,
        entry: null,
        imageUrl: null,
        error: `Not found: ${item.raw}`,
      };
    }

    // If member specified, find exact match
    let match: (ObjektEntry & { frontImage?: string }) | undefined;
    if (item.member) {
      match = matches.find((m) => m.member === item.member);
    } else {
      match = matches[0];
    }

    if (!match) {
      return {
        parsed: item,
        entry: null,
        imageUrl: null,
        error: `Not found: ${item.raw}`,
      };
    }

    const imageUrl = match.thumbnailImage ?? match.frontImage ?? null;
    return { parsed: item, entry: match, imageUrl };
  });
}
