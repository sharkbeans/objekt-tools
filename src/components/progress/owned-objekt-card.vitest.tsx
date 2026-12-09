import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import type { OwnedObjekt } from "@/lib/owned-objekt-params";
import { OwnedObjektCard, OwnedObjektDialog } from "./owned-objekt-card";

function objekt(overrides: Partial<OwnedObjekt> = {}): OwnedObjekt {
  return {
    objektId: "123456",
    collectionId: "Atom01 SeoYeon 101Z",
    artist: "triples",
    member: "SeoYeon",
    season: "Atom01",
    collectionNo: "101Z",
    class: "First",
    onOffline: "online",
    thumbnailImage: "https://example.test/thumb.png",
    frontImage: "https://example.test/front.png",
    backImage: "https://example.test/back.png",
    accentColor: "#ff00aa",
    serial: 1,
    serialEstimated: false,
    transferable: true,
    ...overrides,
  };
}

describe("OwnedObjektCard", () => {
  it("shows an exact low serial with the rare-serial shimmer", () => {
    render(<OwnedObjektCard objekt={objekt()} onOpen={vi.fn()} />);
    const serial = screen.getByText("#00001");
    expect(serial.className).toContain("t-serial-gold");
  });

  it("marks an estimated serial as approximate and drops the shimmer", () => {
    render(
      <OwnedObjektCard
        objekt={objekt({ serialEstimated: true })}
        onOpen={vi.fn()}
      />,
    );
    const serial = screen.getByText("~#00001");
    expect(serial.className).not.toContain("t-serial-rare");
    expect(screen.queryByText("#00001")).not.toBeInTheDocument();
  });

  it("shows a lock only on objekts that aren't transferable", () => {
    const { rerender } = render(
      <OwnedObjektCard objekt={objekt()} onOpen={vi.fn()} />,
    );
    expect(screen.queryByTitle("Not transferable")).not.toBeInTheDocument();

    rerender(
      <OwnedObjektCard
        objekt={objekt({ transferable: false })}
        onOpen={vi.fn()}
      />,
    );
    expect(screen.getByTitle("Not transferable")).toBeInTheDocument();
  });

  it("opens the objekt on click", () => {
    const onOpen = vi.fn();
    const item = objekt();
    render(<OwnedObjektCard objekt={item} onOpen={onOpen} />);
    screen.getByRole("button").click();
    expect(onOpen).toHaveBeenCalledWith(item);
  });
});

describe("OwnedObjektDialog", () => {
  it("shows the back image when the collection has one", () => {
    render(<OwnedObjektDialog objekt={objekt()} onOpenChange={vi.fn()} />);
    expect(
      screen.getByAltText("Atom01 SeoYeon 101Z (back)"),
    ).toBeInTheDocument();
    expect(screen.queryByText("No back image yet")).not.toBeInTheDocument();
  });

  it("handles a Base collection with no back image", () => {
    render(
      <OwnedObjektDialog
        objekt={objekt({ backImage: "" })}
        onOpenChange={vi.fn()}
      />,
    );
    expect(screen.getByText("No back image yet")).toBeInTheDocument();
    expect(
      screen.queryByAltText("Atom01 SeoYeon 101Z (back)"),
    ).not.toBeInTheDocument();
  });

  it("shows an estimated serial on its own, without an explanation", () => {
    render(
      <OwnedObjektDialog
        objekt={objekt({ serial: 1313, serialEstimated: true })}
        onOpenChange={vi.fn()}
      />,
    );
    expect(screen.getByText("~#01313")).toBeInTheDocument();
    expect(screen.queryByText(/isn't known/)).not.toBeInTheDocument();
  });

  it("shows an unknown serial as unknown", () => {
    render(
      <OwnedObjektDialog
        objekt={objekt({ serial: 0, serialEstimated: true })}
        onOpenChange={vi.fn()}
      />,
    );
    expect(screen.getByText("Serial unknown")).toBeInTheDocument();
  });
});
