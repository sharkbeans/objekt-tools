import {
  boolean,
  integer,
  pgTable,
  text,
  timestamp,
  uuid,
  varchar,
} from "drizzle-orm/pg-core";

export const collections = pgTable("collection", {
  id: uuid().primaryKey(),
  collectionId: text("collection_id").notNull(),
  season: text().notNull(),
  member: text().notNull(),
  artist: text().notNull(),
  collectionNo: text("collection_no").notNull(),
  class: text().notNull(),
  thumbnailImage: text("thumbnail_image").notNull(),
  frontImage: text("front_image").notNull(),
  backImage: text("back_image").notNull(),
  accentColor: text("accent_color").notNull(),
  onOffline: text("on_offline").notNull().$type<"online" | "offline">(),
  // Indexed on the remote — objekt-tcg's catalog-sync already relies on this
  // column for its own incremental sync against the same indexer DB. Used as
  // the cursor for indexer-mirror-sync.ts's syncCollections().
  createdAt: timestamp("created_at", { withTimezone: true }).notNull(),
});

export const objekts = pgTable("objekt", {
  id: varchar().primaryKey(),
  owner: text().notNull(),
  serial: integer().notNull(),
  transferable: boolean().notNull(),
  collectionId: uuid("collection_id").references(() => collections.id),
  // Added by the Base indexer: true when COSMO's real serial is unknown, so
  // `serial` holds an estimate (new Base mints) or 0 (a few old tokens).
  // Never show such a serial as exact.
  serialEstimated: boolean("serial_estimated").notNull(),
});

// Which copies are reprints (RS), decided by our Base indexer for each objekt
// minted into a reprinted season since the drop. The secondary indexer has no
// such table, so read it through reprint-decisions.server.ts only. A copy
// without a row is an original, or was minted in the last few minutes.
export const reprintDecisions = pgTable("reprint_decision", {
  tokenId: varchar("token_id").primaryKey(),
  isReprint: boolean("is_reprint").notNull(),
});

export const transfers = pgTable("transfer", {
  id: varchar({ length: 36 }).primaryKey(),
  from: text().notNull(),
  to: text().notNull(),
  timestamp: timestamp({ withTimezone: true }).notNull(),
  tokenId: text("token_id").notNull(),
  hash: text().notNull(),
  objektId: varchar("objekt_id").references(() => objekts.id),
  collectionId: uuid("collection_id").references(() => collections.id),
});
