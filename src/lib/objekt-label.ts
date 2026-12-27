import { collectionCode } from "@/lib/reprint";
import { getSeasonPrefix } from "@/lib/season-prefix";

export type ObjektLabelItem = {
  collectionId: string;
  collectionNo?: string | null;
  member?: string | null;
  season?: string | null;
  artist?: string | null;
  class?: string | null;
};

/** "Any X" placeholder label for wildcard wants. */
export function anyWantLabel(item: ObjektLabelItem): string {
  if (item.member) return `Any ${item.member}`;
  if (item.season && item.artist) return `Any ${item.artist} ${item.season}`;
  if (item.season) return `Any ${item.season}`;
  if (item.artist) return `Any ${item.artist}`;
  if (item.class) return `Any ${item.class}`;
  return "Any";
}

/** Compact label: "SeoYeon A108", or "SeoYeon A108RS" for a reprint. */
export function formatShortLabel(item: ObjektLabelItem): string {
  if (item.collectionNo && item.member) {
    const prefix = getSeasonPrefix(item.season);
    return `${item.member} ${prefix}${collectionCode({ ...item, collectionNo: item.collectionNo })}`;
  }
  return item.collectionId;
}

/** Tight label: "A108" or "A108RS", without the member name. */
export function formatSeasonNumberLabel(item: ObjektLabelItem): string {
  if (item.collectionNo) {
    const prefix = getSeasonPrefix(item.season);
    return `${prefix}${collectionCode({ ...item, collectionNo: item.collectionNo })}`;
  }
  return item.collectionId;
}
