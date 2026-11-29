export type ValidArtist = "artms" | "tripleS" | "idntt";

export interface CosmoPublicUser {
  id: number;
  nickname: string;
  address: string;
  profileImageUrl?: string;
}

export interface CosmoSearchResult {
  results: CosmoPublicUser[];
}

export interface CosmoUserProfile {
  id: number;
  nickname: string;
  address: string;
  profileImageUrl?: string;
  fandomName: string;
  followDurationDays: number;
  currentStreak: number;
  statusMessage: string | null;
  createdAt: string;
}

export interface CosmoSeasonMeta {
  title: string;
  color?: string;
  backgroundColor?: string;
}

export interface CosmoArtistMember {
  /** Cosmo's member id, as the ranking endpoints take it (not the S-number). */
  id: number;
  name: string;
  order: number;
  profileImageUrl?: string;
}

export interface CosmoArtistDetail {
  seasons?: CosmoSeasonMeta[];
  artistMembers?: CosmoArtistMember[];
}

/** A board kind on Cosmo's in-app ranking. */
export type CosmoRankKind = "hold_objekts_per_season" | "grid_per_season";

/** One board's latest daily snapshot, from `/bff/v3/rank/last`. */
export interface CosmoRankSnapshot {
  kind: CosmoRankKind | string;
  memberId: number;
  /** The end of the period counted — how current the figures are. */
  rangeTo?: string;
  /** Only on stored daily snapshots; live boards omit it. */
  activeAt?: string;
  createdAt?: string;
  /** How many people are on the board. */
  maxRank: number;
  rankingDisplayMode: string;
}

/** One entry on a board. Cosmo numbers ties one after another. */
export interface CosmoRankItem {
  rankNumber: number;
  /** The ranked figure: objekts bought, or grids completed, this season. */
  rankData: number;
  user: { userId: number; nickname: string };
}

/** A board's top entries, from `/bff/v3/rank/top`. */
export interface CosmoRankTop {
  season: string;
  rankItems: CosmoRankItem[];
}

export interface ObjektEntry {
  collectionId: string;
  artist: string;
  member: string;
  collectionNo: string;
  season: string;
  class: string;
  thumbnailImage?: string;
  serial?: number;
  objektId?: string;
}
