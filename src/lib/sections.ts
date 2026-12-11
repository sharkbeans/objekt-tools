// Section → subdomain registry for host-based routing.
//
// The list and create sections are served from their own subdomains
// (list.objekt.my, create.objekt.my) with clean paths: the section's internal
// path prefix (/list, /objekt-maker) is stripped from the public URL and
// re-added by the proxy rewrite. That is enabled by setting
// NEXT_PUBLIC_ROOT_DOMAIN (build-time); when unset, those helpers degrade to
// single-host, path-based behavior.
//
// Collections are different: they live on the root host in every mode.
// objekt.my/@nick is a collector's Grids tab, /@nick/value their Value tab
// and /@nick/<member> a member's grid, all served by the internal /collection
// routes. collect.<domain> and grid.<domain> only redirect there now
// (retiredHostRedirect). An objekt.my account's own card is /u/@nick.
//
// This module must stay edge-safe (no Node APIs): it is imported by the
// proxy, client components, and server code alike.

// The old trade.<domain> section was retired with trades (plan 039);
// src/proxy.ts bounces that host to /match on the root domain.
export type SectionId = "collect" | "list" | "create";

type SectionDef = {
  /** The section's subdomain, or null when it is served on the root host. */
  sub: string | null;
  // Internal base paths owned by this section. Order matters where one is a
  // prefix of another concern — keep longest/most-specific first.
  bases: string[];
};

const SECTIONS: Record<SectionId, SectionDef> = {
  // On the root host, at /@nick: see collectionExternalPath.
  collect: { sub: null, bases: ["/collection"] },
  list: { sub: "list", bases: ["/list"] },
  create: { sub: "create", bases: ["/objekt-maker"] },
};

export const SECTION_IDS = Object.keys(SECTIONS) as SectionId[];

// Paths that only exist on the root domain. "/" is intentionally absent: on a
// section host, "/" is that section's home.
const ROOT_ONLY_PREFIXES = [
  "/notifications",
  "/match",
  "/link",
  "/proofshot",
  "/spin",
  "/sign-in",
  "/sign-up",
  // An objekt.my account's card (/u/@nick).
  "/u",
  // Device-authorization approval page. Must be root-only: it is the
  // verification_uri handed to other devices, so it needs one stable URL.
  "/device",
  // The browser extension's privacy policy. One stable URL, because it is
  // entered into both extension stores and linked from the extension itself.
  "/extension-privacy",
  // The extension's store badges and demo clips (public/extension/), so they
  // load from any host. The bare /extension redirects to /match in
  // next.config.ts, which runs before this proxy.
  "/extension",
];

// Collection routes that aren't a nickname.
const COLLECT_FIXED_SEGMENTS = new Set(["by-wallet"]);

// A collector's Value tab is /@nick/value; internally it is the overview
// with ?view=value (VALUE_VIEW in owned-objekt-params.ts).
const VALUE_SEGMENT = "value";
const VIEW_PARAM = "view";
const VALUE_VIEW = "value";

// Grids, now the default tab at /@nick, used to be /@nick/grids and
// ?view=progress before that. Old links still open it.
const OLD_GRIDS_SEGMENT = "grids";
const OLD_GRIDS_VIEW = "progress";

// Hosts that served collections before they moved to the root host.
const RETIRED_COLLECTION_SUBS = ["collect", "grid"] as const;

export function rootDomain(): string | null {
  return process.env.NEXT_PUBLIC_ROOT_DOMAIN || null;
}

export function subdomainsEnabled(): boolean {
  return rootDomain() !== null;
}

// Also read by `extensions/discord-capture/src/app-origin.ts` — the capture
// extension points its /match delivery, card art and inventory lookups at
// this exact origin, so a build pointed at a local dev server needs only this
// one variable, not a second place to edit.
export function rootUrl(): string {
  const raw = process.env.NEXT_PUBLIC_APP_URL || "https://objekt.my";
  return raw.replace(/\/+$/, "");
}

// Origin for a section host, taking protocol and port from NEXT_PUBLIC_APP_URL
// (so http://lvh.me:3000 works for local subdomain testing). The root origin
// for a section served on the root host.
export function sectionOrigin(section: SectionId): string {
  const domain = rootDomain();
  const sub = SECTIONS[section].sub;
  if (!domain || sub === null) return rootUrl();
  const url = new URL(rootUrl());
  url.hostname = `${sub}.${domain}`;
  return url.origin;
}

export function allOrigins(): string[] {
  const origins = new Set([new URL(rootUrl()).origin]);
  if (subdomainsEnabled()) {
    for (const section of SECTION_IDS) origins.add(sectionOrigin(section));
  }
  return [...origins];
}

// Returns the remainder of `path` after `base` when `base` matches on a
// segment boundary ("" for an exact match), or null when it doesn't match.
function matchBase(path: string, base: string): string | null {
  if (path === base) return "";
  if (path.startsWith(`${base}/`)) return path.slice(base.length);
  return null;
}

function bareHostname(hostname: string): string {
  return hostname.toLowerCase().split(":")[0] ?? "";
}

export function sectionForHostname(
  hostname: string,
): SectionId | "root" | null {
  const domain = rootDomain();
  if (!domain) return null;
  const host = bareHostname(hostname);
  if (host === domain || host === `www.${domain}`) return "root";
  for (const section of SECTION_IDS) {
    const sub = SECTIONS[section].sub;
    if (sub !== null && host === `${sub}.${domain}`) return section;
  }
  return null;
}

// "/@nick" and its encoded form "/%40nick" → "nick" (with anything after it),
// else null.
function atSegment(path: string): string | null {
  if (path.startsWith("/@")) return path.slice(2);
  if (path.startsWith("/%40")) return path.slice(4);
  return null;
}

/** Whether `path` is a collection page on the root host (/@nick...). */
export function isCollectionPath(path: string): boolean {
  return atSegment(path) !== null || matchBase(path, "/collection") !== null;
}

export function isRootOnlyPath(path: string): boolean {
  if (atSegment(path) !== null) return true;
  return ROOT_ONLY_PREFIXES.some((prefix) => matchBase(path, prefix) !== null);
}

// The part of a collection URL after /collection, as the root host shows it:
// "" → "/collection", "/by-wallet/x" unchanged, "/nick/rest" → "/@nick/rest".
function collectionExternalPath(rest: string): string {
  const first = rest.split("/")[1] ?? "";
  if (!first || COLLECT_FIXED_SEGMENTS.has(first)) return `/collection${rest}`;
  return `/@${rest.slice(1)}`;
}

// Internal path → owning section + clean external path.
// "/list/abc" → { list, "/abc" }; "/objekt-maker" → { create, "/" };
// "/collection/nick" → { collect, "/@nick" } (on the root host).
// Returns null for root-owned paths.
export function toExternalPath(
  internalPath: string,
): { section: SectionId; path: string } | null {
  for (const section of SECTION_IDS) {
    for (const base of SECTIONS[section].bases) {
      const rest = matchBase(internalPath, base);
      if (rest === null) continue;
      if (section === "collect") {
        return { section, path: collectionExternalPath(rest) };
      }
      return { section, path: rest === "" ? "/" : rest };
    }
  }
  return null;
}

// Clean external path on a section host → internal route path.
export function toInternalPath(
  section: SectionId,
  externalPath: string,
): string {
  const base = SECTIONS[section].bases[0];
  if (section === "collect") {
    const handle = atSegment(externalPath);
    return handle === null ? externalPath : `${base}/${handle}`;
  }
  if (externalPath === "/") return base;
  return `${base}${externalPath}`;
}

function splitHref(href: string): { path: string; suffix: string } {
  const i = href.search(/[?#]/);
  if (i === -1) return { path: href, suffix: "" };
  return { path: href.slice(0, i), suffix: href.slice(i) };
}

function splitSuffix(suffix: string): {
  params: URLSearchParams;
  hash: string;
} {
  const hashAt = suffix.indexOf("#");
  const query = hashAt === -1 ? suffix : suffix.slice(0, hashAt);
  return {
    params: new URLSearchParams(query.startsWith("?") ? query.slice(1) : query),
    hash: hashAt === -1 ? "" : suffix.slice(hashAt),
  };
}

function withQuery(path: string, params: URLSearchParams, hash = ""): string {
  const query = params.toString();
  return `${path}${query ? `?${query}` : ""}${hash}`;
}

// Internal href (path plus any ?query#hash) → owning section and the href
// its host serves. A collector's overview with ?view=value is their Value
// tab, /@nick/value.
function toExternalHref(
  internalHref: string,
): { section: SectionId; href: string } | null {
  const { path, suffix } = splitHref(internalHref);
  const ext = toExternalPath(path);
  if (!ext) return null;
  const handle = ext.section === "collect" ? atSegment(ext.path) : null;
  if (handle !== null && !handle.includes("/")) {
    const { params, hash } = splitSuffix(suffix);
    const view = params.get(VIEW_PARAM);
    if (view === VALUE_VIEW || view === OLD_GRIDS_VIEW) {
      params.delete(VIEW_PARAM);
      const path =
        view === VALUE_VIEW ? `${ext.path}/${VALUE_SEGMENT}` : ext.path;
      return { section: ext.section, href: withQuery(path, params, hash) };
    }
  }
  return { section: ext.section, href: `${ext.path}${suffix}` };
}

/**
 * How the root host serves a collection URL: the internal route that
 * "/@nick..." is rewritten onto, or where an old-form collection URL
 * (/collection/nick, /@nick/grids) now lives. Null for other paths.
 */
export function rootCollectionRoute(
  path: string,
  search: string,
): { rewrite: string } | { redirect: string } | null {
  const handle = atSegment(path);
  if (handle !== null) {
    const [nick = "", ...rest] = handle.split("/");
    if (!nick) return null;
    const params = new URLSearchParams(search);
    if (rest.length === 0) {
      // Tabs are paths here, never ?view.
      const view = params.get(VIEW_PARAM);
      if (view === VALUE_VIEW || view === OLD_GRIDS_VIEW) {
        params.delete(VIEW_PARAM);
        const tab = view === VALUE_VIEW ? `/${VALUE_SEGMENT}` : "";
        return { redirect: withQuery(`/@${nick}${tab}`, params) };
      }
      // Account cards once linked to /@0x... for a wallet with no
      // nickname; the collection resolves a wallet at by-wallet.
      if (/^0x[0-9a-f]{40}$/i.test(nick)) {
        return { rewrite: `/collection/by-wallet/${nick}${search}` };
      }
    }
    if (rest.length === 1 && rest[0] === OLD_GRIDS_SEGMENT) {
      params.delete(VIEW_PARAM);
      return { redirect: withQuery(`/@${nick}`, params) };
    }
    if (rest.length === 1 && rest[0] === VALUE_SEGMENT) {
      params.set(VIEW_PARAM, VALUE_VIEW);
      return { rewrite: withQuery(`/collection/${nick}`, params) };
    }
    return { rewrite: `/collection/${handle}${search}` };
  }

  // /collection/nick and friends: the internal form, never linked any more.
  const ext = toExternalHref(`${path}${search}`);
  if (ext?.section === "collect" && ext.href !== `${path}${search}`) {
    return { redirect: ext.href };
  }
  return null;
}

/**
 * Where a page on a retired collection host now lives: collect.<domain>
 * (collections) and grid.<domain> (whose overview was the Grids tab) both
 * moved onto the root host. Null for any other host.
 */
export function retiredHostRedirect(
  hostname: string,
  path: string,
  search: string,
): string | null {
  const domain = rootDomain();
  if (!domain) return null;
  const host = bareHostname(hostname);
  const sub = RETIRED_COLLECTION_SUBS.find(
    (retired) => host === `${retired}.${domain}`,
  );
  if (!sub) return null;

  let internal: string;
  const handle = atSegment(path);
  if (path === "/") {
    internal = "/collection";
  } else if (handle !== null) {
    internal = `/collection/${handle}`;
  } else if (matchBase(path, "/by-wallet") !== null) {
    internal = `/collection${path}`;
  } else if (toExternalPath(path) !== null || isRootOnlyPath(path)) {
    // Another section's internal path, or a root page.
    internal = path;
  } else {
    // collect.<domain>/nick/member: links from before collections took an @.
    internal = `/collection${path}`;
  }

  return sectionAbsoluteUrl(`${internal}${search}`);
}

// The one link helper components use. Call sites always write the INTERNAL
// path form ("/list/abc", "/collection/nick"); this emits the right shape:
//  - a collection path → its root-host form ("/@nick", "/@nick/value"), in
//    every mode
//  - subdomains disabled → any other internal path, unchanged
//  - path owned by the host being rendered → clean relative path ("/new") so
//    navigation stays a soft client-side nav
//  - path owned by another host → absolute URL on that host
//  - root-owned path → relative on the root host; absolute root URL when
//    `currentSection` says we're rendering on a section host
// Never derive `currentSection` from `window` in rendered hrefs — pass it
// explicitly (from a section directory, or from the layout's host-derived
// prop), so SSR and client render identically. "collect" means a collection
// page, which is on the root host.
export function sectionHref(
  internalHref: string,
  opts?: { currentSection?: SectionId },
): string {
  const ext = toExternalHref(internalHref);
  if (!subdomainsEnabled()) {
    return ext?.section === "collect" ? ext.href : internalHref;
  }
  const here = hostOf(opts?.currentSection);
  if (!ext) return here ? `${rootUrl()}${internalHref}` : internalHref;
  if (hostOf(ext.section) === here) return ext.href;
  return `${sectionOrigin(ext.section)}${ext.href}`;
}

// The subdomain section a page renders on, or null for the root host.
function hostOf(section: SectionId | undefined): SectionId | null {
  if (!section || SECTIONS[section].sub === null) return null;
  return section;
}

// Absolute URL for server-generated links (Discord DMs, OG tags, canonicals).
export function sectionAbsoluteUrl(internalHref: string): string {
  const ext = toExternalHref(internalHref);
  if (ext && (subdomainsEnabled() || ext.section === "collect")) {
    return `${sectionOrigin(ext.section)}${ext.href}`;
  }
  return `${rootUrl()}${internalHref}`;
}
