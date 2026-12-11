import { NextResponse } from "next/server";
import { getMemberImages } from "@/lib/progress/member-images.server";

export const dynamic = "force-dynamic";

export async function GET() {
  const images = await getMemberImages();

  return NextResponse.json(
    { images },
    {
      headers: {
        "Cache-Control": "public, max-age=3600, stale-while-revalidate=7200",
      },
    },
  );
}
