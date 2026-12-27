import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { MemberDexContent } from "@/components/progress/member-dex-content";

vi.mock("next/navigation", () => {
  const params = new URLSearchParams("view=collection");
  const router = { push: vi.fn(), replace: vi.fn() };
  return {
    useRouter: () => router,
    usePathname: () => "/collection/juny/SeoYeon",
    useSearchParams: () => params,
  };
});
vi.mock("@/lib/auth-client", () => ({
  useSession: () => ({ data: null, isPending: false }),
}));

const card = (collectionNo: string) => ({
  collectionId: `atom01-seoyeon-${collectionNo.toLowerCase()}`,
  collectionNo,
  season: "Atom01",
  class: "First",
  onOffline: "online",
  thumbnailImage: `https://imagedelivery.example/${collectionNo}`,
  frontImage: "",
  backImage: "",
  accentColor: "#000000",
  member: "SeoYeon",
  artist: "tripleS",
  baseProgressCountable: !collectionNo.endsWith("RS"),
});

function open(numbers: string[]) {
  return render(
    <QueryClientProvider
      client={
        new QueryClient({ defaultOptions: { queries: { enabled: false } } })
      }
    >
      <MemberDexContent
        nickname="juny"
        address="0x1"
        member="SeoYeon"
        initialCatalog={{
          member: "SeoYeon",
          artist: "tripleS",
          collections: numbers.map(card),
        }}
        availableSeasons={["Atom01"]}
      />
    </QueryClientProvider>,
  );
}

describe("the Show reprints switch", () => {
  beforeEach(() => {
    localStorage.clear();
    vi.stubGlobal(
      "matchMedia",
      vi.fn(() => ({
        matches: false,
        addEventListener: vi.fn(),
        removeEventListener: vi.fn(),
      })),
    );
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response("{}", { status: 503 })),
    );
  });
  afterEach(() => vi.unstubAllGlobals());

  it("starts on, hides only reprints, and is remembered", () => {
    const first = open(["101Z", "101RS"]);
    const toggle = screen.getByRole("switch", { name: "Show reprints" });
    expect(toggle.getAttribute("aria-checked")).toBe("true");
    expect(screen.getByAltText("101RS")).toBeTruthy();

    fireEvent.click(toggle);
    expect(screen.queryByAltText("101RS")).toBeNull();
    expect(screen.getByAltText("101Z")).toBeTruthy();

    first.unmount();
    open(["101Z", "101RS"]);
    expect(screen.queryByAltText("101RS")).toBeNull();
  });

  it("isn't there for a member without reprints", () => {
    open(["101Z"]);
    expect(screen.queryByRole("switch", { name: "Show reprints" })).toBeNull();
  });
});
