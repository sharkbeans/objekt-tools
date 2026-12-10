import type { Metadata } from "next";
import {
  type HomeCopy,
  HomeScreen,
  type HomeTool,
} from "@/components/home/home-screen";
// Screenshots of each tool in use. Imported, not served from public/, so
// each gets a content-hashed URL and a replaced file is never cached stale.
import listsTile from "@/components/home/tiles/lists.webp";
import objektifyTile from "@/components/home/tiles/objektify.webp";
import proofshotTile from "@/components/home/tiles/proofshot.webp";
import spinTile from "@/components/home/tiles/spin.webp";
import valueTile from "@/components/home/tiles/value.webp";
import { rootUrl, sectionHref } from "@/lib/sections";

const description =
  "Track your tripleS, ARTMS and idntt objekt grids, see every FCO you're missing, and find who on Discord has them. Free fan-made tools for Cosmo collectors.";

// The link preview's image is src/app/opengraph-image.tsx.
export const metadata: Metadata = {
  title: "objekt.my | Cosmo objekt grid tracker & trade matcher",
  description,
  alternates: { canonical: "/" },
  openGraph: {
    title: "objekt.my: Cosmo objekt grid tracker & trade matcher",
    description,
    url: "/",
    siteName: "objekt.my",
    type: "website",
  },
  twitter: {
    card: "summary_large_image",
    title: "objekt.my: Cosmo objekt grid tracker & trade matcher",
    description,
  },
};

// Tells Google the site's name, for the name it shows above results.
const WEBSITE_JSON_LD = {
  "@context": "https://schema.org",
  "@type": "WebSite",
  name: "objekt.my",
  url: `${rootUrl()}/`,
};

// The loop the site is built around, as two steps for someone new: see what
// your grids are missing, then find who on Discord has it. The intro title
// is the page's heading for screen readers only.
const copy: HomeCopy = {
  intro: {
    title: "Cosmo Tools for Collectors",
  },
  grids: {
    word: "Grids",
    title: "Check grids & value",
    body: "See your grid progress and what your objekts are worth.",
    searchPlaceholder: "Cosmo nickname",
    searchButton: "Search",
    linkPrompt: "Your own account?",
    link: { label: "Link your Cosmo", href: sectionHref("/link") },
  },
  match: {
    word: "Match",
    title: "Find trades on channels",
    body: "Smart search for Discord trade posts that have the objekts you need.",
    primary: { label: "Open matcher", href: sectionHref("/match") },
    secondary: { label: "Get the extension", href: sectionHref("/match") },
  },
};

const tools: HomeTool[] = [
  {
    id: "lists",
    label: "Lists",
    description: "Turn a tradelist into a shareable page.",
    href: sectionHref("/list"),
    image: listsTile,
  },
  {
    id: "objektify",
    label: "Objektify",
    description: "Create custom objekt cards.",
    href: sectionHref("/objekt-maker"),
    image: objektifyTile,
  },
  {
    id: "proofshot",
    label: "Proofshot",
    description: "Generate proofshot images.",
    href: sectionHref("/proofshot"),
    image: proofshotTile,
  },
  {
    id: "spin",
    label: "Spin Simulator",
    description: "Try a Cosmo spin. Not a real draw.",
    href: sectionHref("/spin"),
    image: spinTile,
  },
  // Dev-only until the inventory value page ships: its route 404s in
  // production (see docs/inventory-value.md), so the tile stays out there.
  ...(process.env.NODE_ENV === "production"
    ? []
    : [
        {
          id: "value",
          label: "Inventory Value",
          description: "See what your objekts are worth.",
          href: sectionHref("/dev/inventory-value/concepts"),
          image: valueTile,
        },
      ]),
];

export default function HomePage() {
  return (
    <>
      <script
        type="application/ld+json"
        // biome-ignore lint/security/noDangerouslySetInnerHtml: static JSON-LD, escaped per the Next.js JSON-LD guide
        dangerouslySetInnerHTML={{
          __html: JSON.stringify(WEBSITE_JSON_LD).replace(/</g, "\\u003c"),
        }}
      />
      <HomeScreen copy={copy} tools={tools} />
    </>
  );
}
