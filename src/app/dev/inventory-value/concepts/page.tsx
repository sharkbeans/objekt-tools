import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { asCurrency } from "@/components/inventory-value/money";
import { sectionAbsoluteUrl } from "@/lib/sections";
import { type ConceptId, Concepts } from "./concepts";

type SearchParams = Promise<{ [key: string]: string | string[] | undefined }>;

export async function generateMetadata({
  searchParams,
}: {
  searchParams: SearchParams;
}): Promise<Metadata> {
  const { nick, currency } = await searchParams;
  const code = asCurrency(currency);
  const nickname = typeof nick === "string" ? nick.trim() : "";
  if (!nickname) return { title: "Inventory value concepts (dev) | objekt.my" };
  const title = `${nickname}'s inventory value | objekt.my`;
  const description = `What ${nickname}'s Cosmo objekts are worth at today's lowest asking prices.`;
  // URL only: the image route does its own valuing when a crawler asks.
  const image = {
    url: sectionAbsoluteUrl(
      `/dev/inventory-value/og?nick=${encodeURIComponent(nickname)}${code ? `&currency=${code}` : ""}`,
    ),
    width: 1200,
    height: 630,
    type: "image/png",
  };
  return {
    title,
    description,
    openGraph: { title, description, images: [image] },
    twitter: {
      card: "summary_large_image",
      title,
      description,
      images: [image],
    },
  };
}

const IDS: ConceptId[] = ["portfolio", "binder", "share"];

export default async function InventoryValueConceptsPage({
  searchParams,
}: {
  searchParams: SearchParams;
}) {
  if (process.env.NODE_ENV === "production") notFound();
  const { nick, v, currency } = await searchParams;
  const concept = IDS.find((id) => id === v) ?? "portfolio";
  return (
    <Concepts
      initialNickname={typeof nick === "string" ? nick : ""}
      initialConcept={concept}
      initialCurrency={asCurrency(currency)}
    />
  );
}
