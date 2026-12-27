import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { GridSection } from "@/components/progress/grid-section";
import type { ProgressCollection } from "@/lib/progress/types";

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn() }),
}));
vi.mock("@/lib/auth-client", () => ({
  useSession: () => ({ data: null, isPending: false }),
}));

function card(
  collectionNo: string,
  ownedCount: number,
  cls = "First",
): ProgressCollection {
  return {
    collectionId: `atom01-seoyeon-${collectionNo.toLowerCase()}`,
    collectionNo,
    season: "Atom01",
    class: cls,
    onOffline: "online",
    thumbnailImage: `https://imagedelivery.example/${collectionNo}`,
    frontImage: "",
    backImage: "",
    accentColor: "#000000",
    ownedCount,
    transferableCount: ownedCount,
    globalTotalCount: 100,
    globalTradableCount: 100,
    gridMintCount: 0,
    progressCountable: true,
    member: "SeoYeon",
    artist: "tripleS",
  };
}

describe("a grid with reprints released", () => {
  it("keeps eight slots, fills them from either card and names the RS reward", () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => Response.json({})),
    );
    // 101 only as a reprint, 102 as both, the rest as originals.
    const collections = Array.from({ length: 8 }, (_, i) => {
      const no = 101 + i;
      return [
        card(`${no}Z`, no === 101 ? 0 : 1),
        card(`${no}RS`, no <= 102 ? 1 : 0),
      ];
    }).flat();
    collections.push(card("201RS", 0, "Special"), card("201Z", 0, "Special"));

    const { container } = render(
      <QueryClientProvider client={new QueryClient()}>
        <GridSection
          member="SeoYeon"
          season="Atom01"
          isCurrentSeason={false}
          collections={collections}
          address="0x1"
          nickname="juny"
          viewConsumed
          ownershipLoaded
          tradabilityLoaded
        />
      </QueryClientProvider>,
    );

    expect(container.textContent).toContain("8/8 · 1 griddable (1 RS)");
    expect(container.textContent).toContain("Find 7 missing");
    expect(screen.getByText("101 RS")).toBeTruthy();
    expect(screen.getByText("102 + RS")).toBeTruthy();
    expect(screen.getByText("108")).toBeTruthy();
    expect(screen.getByAltText("101RS")).toBeTruthy();
    expect(screen.queryByAltText("103RS")).toBeNull();
    // The usual reward leads the cycle.
    expect(screen.getByText("201")).toBeTruthy();
    vi.unstubAllGlobals();
  });
});
