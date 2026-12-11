import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { HiddenValue, ValuePrivacy } from "./value-privacy";

const mocks = vi.hoisted(() => ({
  session: null as { user: { id: string } } | null,
}));

vi.mock("@/lib/auth-client", () => ({
  useSession: () => ({ data: mocks.session, isPending: false }),
}));

const MINE = "0xabc";

/** Answers the link status, and the save with `saves`. */
function server(
  link: { address: string; hideValue: boolean } | null,
  saves = true,
) {
  const fetch = vi.fn(async (url: string, _init?: RequestInit) =>
    url === "/api/cosmo/status"
      ? Response.json(link && { nickname: "me", ...link }, {
          status: link ? 200 : 404,
        })
      : Response.json({}, { status: saves ? 200 : 500 }),
  );
  vi.stubGlobal("fetch", fetch);
  return fetch;
}

function show() {
  render(
    <QueryClientProvider client={new QueryClient()}>
      <ValuePrivacy nickname="me" address={MINE} />
    </QueryClientProvider>,
  );
}

afterEach(() => {
  mocks.session = null;
  vi.unstubAllGlobals();
});

describe("hiding a collection's value", () => {
  it("takes signing in and linking", async () => {
    server(null);
    show();
    const link = screen.getByRole("link", { name: "Yours? Hide it" });
    expect(link.getAttribute("href")).toMatch(/^\/link\?nickname=me&returnTo=/);
    expect(screen.queryByRole("switch")).toBeNull();
  });

  it("takes linking when signed in", async () => {
    mocks.session = { user: { id: "u" } };
    server(null);
    show();
    expect(
      await screen.findByRole("link", { name: "Yours? Hide it" }),
    ).toBeTruthy();
  });

  it("isn't offered on someone else's", async () => {
    mocks.session = { user: { id: "u" } };
    const fetch = server({ address: "0xother", hideValue: false });
    show();
    await waitFor(() => expect(fetch).toHaveBeenCalled());
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(screen.queryByRole("switch")).toBeNull();
    expect(screen.queryByRole("link")).toBeNull();
  });

  it("saves the owner's choice", async () => {
    mocks.session = { user: { id: "u" } };
    // Addresses differ only in case: still theirs.
    const fetch = server({ address: MINE.toUpperCase(), hideValue: false });
    show();
    const toggle = await screen.findByRole("switch", {
      name: "Hide from others",
    });
    expect(toggle.getAttribute("aria-checked")).toBe("false");
    fireEvent.click(toggle);
    await waitFor(() =>
      expect(fetch).toHaveBeenCalledWith(
        "/api/inventory-value/privacy",
        expect.objectContaining({
          method: "PUT",
          body: JSON.stringify({ hidden: true }),
        }),
      ),
    );
    await waitFor(() =>
      expect(toggle.getAttribute("aria-checked")).toBe("true"),
    );
  });

  it("goes back if it couldn't be saved", async () => {
    mocks.session = { user: { id: "u" } };
    server({ address: MINE, hideValue: true }, false);
    show();
    const toggle = await screen.findByRole("switch");
    expect(toggle.getAttribute("aria-checked")).toBe("true");
    fireEvent.click(toggle);
    await waitFor(() => expect(toggle.hasAttribute("disabled")).toBe(false));
    expect(toggle.getAttribute("aria-checked")).toBe("true");
  });
});

describe("a hidden value", () => {
  it("lets its owner sign in to see it", () => {
    render(<HiddenValue nickname="me" />);
    expect(screen.getByText("Value hidden")).toBeTruthy();
    expect(screen.getByRole("link", { name: "Yours? Sign in" })).toBeTruthy();
  });
});
