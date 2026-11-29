import { NextResponse } from "next/server";
import { validateNickname } from "@/lib/cosmo/resolve-nickname";
import { realMembersByArtist, validArtists } from "@/lib/filters";
import { getObjektPurchaseRank } from "@/lib/progress/objekt-rank";
import { decodeRouteParam } from "@/lib/route-params";

/**
 * Where a nickname ranks among this season's buyers of a member's objekts,
 * from Cosmo's own Objekt ranking (bought objekts only — gifts don't count).
 * Current season only, since Cosmo serves no other. The board is cached per
 * member, so this costs Cosmo nothing per visitor.
 */
export async function GET(
  _request: Request,
  { params }: { params: Promise<{ nickname: string; member: string }> },
) {
  const { nickname: rawNickname, member: rawMember } = await params;
  const nickname = decodeRouteParam(rawNickname);
  const member = decodeRouteParam(rawMember);

  if (!nickname || !validateNickname(nickname)) {
    return NextResponse.json({ error: "Invalid nickname" }, { status: 400 });
  }
  const artist = member
    ? validArtists.find((a) => realMembersByArtist[a].includes(member))
    : undefined;
  if (!member || !artist) {
    return NextResponse.json({ error: "Member not found" }, { status: 404 });
  }

  try {
    const rank = await getObjektPurchaseRank(nickname, artist, member);
    if (!rank) {
      return NextResponse.json({ error: "No ranking" }, { status: 404 });
    }
    return NextResponse.json({ artist, ...rank });
  } catch (error) {
    console.warn("Objekt rank: Cosmo unavailable", error);
    return NextResponse.json(
      { error: "Cosmo is temporarily unavailable. Try again later." },
      { status: 503 },
    );
  }
}
