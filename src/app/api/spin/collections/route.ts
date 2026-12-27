import { and, asc, ilike, inArray, not } from "drizzle-orm";
import { NextResponse } from "next/server";
import { mirror } from "@/lib/db/indexer-mirror";
import { collections } from "@/lib/db/indexer-schema";
import { isReprint } from "@/lib/reprint";
import { getCached } from "@/lib/server-cache";

export const dynamic = "force-dynamic";

const spinClasses = [
  "First",
  "Basic",
  "Special",
  "Premier",
  "Unit",
  "First Class",
  "Basic Class",
  "Special Class",
  "Premier Class",
  "Unit Class",
];

export async function GET() {
  try {
    const rows = await getCached(
      "spin:collections:v3",
      10 * 60_000,
      async () => {
        const spinnable = await mirror
          .select({
            collectionId: collections.collectionId,
            artist: collections.artist,
            member: collections.member,
            collectionNo: collections.collectionNo,
            season: collections.season,
            class: collections.class,
            frontImage: collections.frontImage,
            backImage: collections.backImage,
            thumbnailImage: collections.thumbnailImage,
          })
          .from(collections)
          .where(
            and(
              inArray(collections.class, spinClasses),
              not(ilike(collections.collectionNo, "%A")),
            ),
          )
          .orderBy(
            asc(collections.season),
            asc(collections.class),
            asc(collections.member),
            asc(collections.collectionNo),
          );
        // Cosmo only gives a reprint for spinning a reprint, so an ordinary spin
        // must not land on one.
        return spinnable.filter((row) => !isReprint(row));
      },
    );

    return NextResponse.json(
      { results: rows },
      {
        headers: {
          "Cache-Control": "public, max-age=300, stale-while-revalidate=1800",
        },
      },
    );
  } catch (error) {
    console.warn("Failed to load spin collections", error);
    return NextResponse.json(
      { error: "Failed to load spin collections", results: [] },
      {
        headers: {
          "Cache-Control": "no-store",
        },
      },
    );
  }
}
