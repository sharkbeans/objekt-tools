"use client";

import {
  ArrowDownIcon,
  ArrowLeftRightIcon,
  Loader2Icon,
  PencilIcon,
  PlusIcon,
  PuzzleIcon,
  ShoppingBagIcon,
  TagIcon,
  XIcon,
} from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import { CosmoNicknameInput } from "@/components/cosmo/cosmo-nickname-input";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Textarea } from "@/components/ui/textarea";
import { useExtensionPresence } from "@/hooks/use-extension-presence";
import { track } from "@/lib/analytics";
import { useSession } from "@/lib/auth-client";
import {
  fetchInventoryByNickname,
  type OwnedEntry,
} from "@/lib/cosmo-inventory";
import {
  cardKeysAnswering,
  indexOwned,
  matchTranscript,
  objektKey,
  parseOffering,
} from "@/lib/discord/match";
import { askingPrice, formatPrice } from "@/lib/discord/price";
import {
  collectDeskCards,
  type DeskCard,
  type DeskMode,
  type DeskPost,
  deskLabel,
  indexDeskPosts,
  keyedItems,
  latestDeskPosts,
  selectDeskPosts,
} from "@/lib/discord/trade-desk";
import {
  analyzeTranscript,
  mergeTranscripts,
  type TranscriptMessage,
} from "@/lib/discord/transcript";
import {
  buildVerification,
  fetchInventoryForVerification,
  type VerificationState,
} from "@/lib/discord/verify";
import {
  type ExternalListImport,
  type ExternalListLink,
  externalItemToParsed,
} from "@/lib/external-list";
import {
  encodeGridTradeStash,
  GRID_TRADE_HASH_PARAM,
} from "@/lib/grid-trade-stash";
import type { SavedHuntView } from "@/lib/hunts/saved-hunts";
import {
  addCapture,
  type Capture,
  captureLabel,
  deliveredCapture,
  formatCoverage,
  hiddenPosts,
  manualCapture,
  type NewCapture,
  postCounts,
  renameCapture,
  rescanWants,
  STALE_SNOOZE_MS,
  settleCaptures,
  staleCaptures,
} from "@/lib/match/captures";
import {
  PAGE_SOURCE,
  type PageMessage,
  readExtensionMessage,
} from "@/lib/match/extension-handoff";
import {
  type HuntParams,
  readHuntParams,
  stripHuntParams,
} from "@/lib/match/hunt-url";
import {
  authorSeenId,
  postSeenId,
  type SeenId,
  type SeenKind,
} from "@/lib/match/seen-id";
import {
  clearRemoteSeen,
  dropRemoteSeen,
  fetchRemoteSeen,
  loadHideSeen,
  loadLocalSeen,
  pushRemoteSeen,
  saveHideSeen,
  saveLocalSeen,
} from "@/lib/match/seen-store";
import { openExtensionPanel, sendHuntToExtension } from "@/lib/match/send-hunt";
import {
  blocksToTranscript,
  countNewPosts,
  dropCapture,
  linksOf,
  MAX_BLOCKS,
  membershipOf,
  mergeBlocks,
  readBlocks,
  type StoredBlock,
} from "@/lib/match/transcript-blocks";
import {
  clearBlocks,
  loadDesk,
  saveCaptures,
  saveDesk,
} from "@/lib/match/transcript-store";
import type { ParsedItem } from "@/lib/paste-parser";
import { resolveForPoster } from "@/lib/poster/poster-resolver";
import { collectionCode } from "@/lib/reprint";
import { sectionHref } from "@/lib/sections";
import {
  CaptureButton,
  CaptureLibrary,
  StaleCapturesAlert,
} from "./capture-library";
import { captureTraders } from "./capture-matches";
import { ContactResults } from "./desk-contacts";
import { type DeskBadge, DeskGrid } from "./desk-grid";
import { matchesDeskQuery, parseDeskQuery, pinMatches } from "./desk-search";
import { MatchOnboarding } from "./match-onboarding";
import { MyHuntsMenu } from "./my-hunts-menu";
import { NewCaptureDialog } from "./new-capture-dialog";
import { PostDialog } from "./post-dialog";

const NICK_KEY = "match:nickname:v1";
/** The Cosmo nickname whose inventory last loaded, reloaded on the next visit. */
const INVENTORY_KEY = "match:inventory-nickname:v1";
const THEIR_SEARCH_KEY = "match:their-search:v1";
const SPOTLIGHT_KEY = "match:spotlight:v1";
const OFFERING_KEY = "match:offering:v1";
const WANTING_KEY = "match:wants:v1";
const PICKED_KEY = "match:picked:v1";
const COLS_KEY = "match:columns:v1";
/** Until when "Not now" on the stale alert holds, in ms. */
const STALE_SNOOZE_KEY = "match:stale-snooze:v1";
/** How often an open desk notices its captures have aged. */
const CLOCK_TICK_MS = 5 * 60_000;
const COLUMN_CHOICES = [4, 5, 6, 7, 8, 10, 12] as const;
const DEFAULT_COLUMNS = 8;
const COLUMNS_BESIDE_PANEL = 4;
const EMPTY_KEYS = new Set<string>();
const NO_TRADERS: ReadonlyMap<string, number> = new Map();
const EMPTY_SEEN: ReadonlySet<SeenId> = new Set<SeenId>();
/** The two ids a post can be hidden by: itself, or its author. */
/** The server is shedding list imports (429/503); retry later, don't report. */
class ListImportsPausedError extends Error {}

type PostSeenIds = { post: SeenId; author: SeenId };
const EMPTY_SEEN_IDS: ReadonlyMap<string, PostSeenIds> = new Map();
const MODES = [
  {
    id: "wtt",
    label: "WTT",
    icon: ArrowLeftRightIcon,
    hint: "Choose what you can give or what you want. The other side shows cards connected through the same trader.",
  },
  {
    id: "wtb",
    label: "WTB",
    icon: ShoppingBagIcon,
    hint: "Pick cards for sale on the right, compare sellers below, then copy a Discord name to contact them.",
  },
  {
    id: "wts",
    label: "WTS",
    icon: TagIcon,
    hint: "Pick your cards on the left to see who is looking to buy them, with bids where stated.",
  },
] as const;

const SAMPLE = `haerin.exe — 3:44 PM
HAVE
SeoYeon CC101 CC112
Mayu CC103
WANT
JiYeon CC102
Xinyu CC101
yeonji_stan — 3:52 PM
HAVE
ChaeYeon CC104
WANT
Nien CC301
Chiruka — 4:01 PM
WTS
SeoYeon CC101 $3
Mayu CC103 $5
PayPal or Wise
ezilama — 4:02 PM
WTB
JiYeon CC102 $4
Xinyu CC101 $2`;

type ImportState =
  | { status: "loading"; links: ExternalListLink[] }
  | {
      status: "loaded";
      links: ExternalListLink[];
      imports: ExternalListImport[];
      errors: { link: ExternalListLink; message: string }[];
    };

function toggle(set: Set<string>, key: string) {
  const next = new Set(set);
  if (next.has(key)) next.delete(key);
  else next.add(key);
  return next;
}

/** Traders, not posts: one person's two separate lists are still one trader. */
function traderCount(posts: readonly DeskPost[]) {
  return new Set(posts.map((post) => post.message.author)).size;
}

/**
 * Most traders first, by the same count the card's badge shows — narrowed by
 * the other grid's picks. A grid is never narrowed by its own picks, so picking
 * a card cannot reorder the grid it was picked from. Ties fall back to the
 * whole mode pool, then the card name, so the order stays stable.
 */
function byTraders(
  cards: DeskCard[],
  pool: ReadonlyMap<string, DeskCard>,
): DeskCard[] {
  return cards
    .map((card) => ({
      card,
      count: traderCount(card.posts),
      pooled: traderCount(pool.get(card.key)?.posts ?? []),
    }))
    .sort(
      (a, b) =>
        b.count - a.count ||
        b.pooled - a.pooled ||
        deskLabel(a.card.item).localeCompare(deskLabel(b.card.item)),
    )
    .map(({ card }) => card);
}

/**
 * What is picked, from both sides, in one strip above the two columns.
 *
 * One strip rather than a tray in each column: a tray appearing on one side only
 * pushed that side's cards out of line with the other's. A pick can also be on
 * another page of a grid or filtered out of it, and this is still how to remove
 * it. Nothing shows until something is picked.
 */
function SelectionTray({
  picks,
  onClear,
}: {
  picks: { key: string; label: string; remove: () => void }[];
  onClear: () => void;
}) {
  if (!picks.length) return null;
  return (
    <div className="flex max-h-28 flex-wrap items-center gap-2 overflow-y-auto">
      {picks.map(({ key, label, remove }) => (
        <button
          key={key}
          type="button"
          aria-label={`Remove ${label}`}
          onClick={remove}
          className="inline-flex items-center gap-1.5 rounded-md border border-primary/30 bg-primary/10 px-2 py-1 text-sm text-primary"
        >
          {label}
          <XIcon className="size-3.5" />
        </button>
      ))}
      <Button size="sm" variant="ghost" onClick={onClear}>
        Clear selections
      </Button>
    </div>
  );
}

/**
 * A hunt was just opened here and the extension is installed: offer to make
 * it the extension's want list too, so the next Discord scroll looks for it.
 * This is also the path for grids served from another host (collect.*),
 * where the extension's bridge does not run and the grid dialog cannot offer
 * it directly.
 */
function HuntSendBar({
  hunt,
  onDismiss,
}: {
  hunt: HuntParams;
  onDismiss: () => void;
}) {
  const [sending, setSending] = useState(false);
  const send = async () => {
    setSending(true);
    const ok = await sendHuntToExtension(hunt, { source: "match" });
    setSending(false);
    // The extension brings the user's Discord tab forward itself.
    if (ok) {
      onDismiss();
    } else {
      toast.error("Objekt Match didn’t answer. Reload this page and retry.");
    }
  };
  const count = hunt.wants.length;
  return (
    <div className="flex flex-wrap items-center gap-3 rounded-xl border bg-card px-4 py-3">
      <PuzzleIcon className="size-5 shrink-0 text-primary" />
      <p className="min-w-0 flex-1 text-sm">
        Looking for {count} objekt{count === 1 ? "" : "s"}. Add{" "}
        {count === 1 ? "it" : "them"} to Objekt Match so your next Discord
        scroll flags who has {count === 1 ? "it" : "them"}.
      </p>
      <Button size="sm" onClick={send} disabled={sending}>
        {sending && <Loader2Icon className="size-4 animate-spin" />}
        Add to Objekt Match
      </Button>
      <button
        type="button"
        aria-label="Dismiss"
        onClick={onDismiss}
        className="rounded-md p-1 text-muted-foreground hover:text-foreground"
      >
        <XIcon className="size-4" />
      </button>
    </div>
  );
}

export function MatchClient() {
  const [mode, setMode] = useState<DeskMode>("wtt");
  /** Every stored post, parsed once. `messages` is what the captures let through. */
  const [allMessages, setAllMessages] = useState<TranscriptMessage[]>([]);
  const [captures, setCaptures] = useState<Capture[]>([]);
  /** Post content key -> the captures that saw it. */
  const [membership, setMembership] = useState<
    ReadonlyMap<string, readonly string[]>
  >(() => new Map());
  // Only ever read once the stored posts have loaded, so the value computed on
  // the server never reaches the markup.
  const [now, setNow] = useState(() => Date.now());
  const [staleSnooze, setStaleSnooze] = useState(0);
  const [offering, setOffering] = useState("");
  const [wanting, setWanting] = useState("");
  const [theirSearch, setTheirSearch] = useState("");
  const [nickname, setNickname] = useState("");
  const [owned, setOwned] = useState<OwnedEntry[]>([]);
  const [loadingInv, setLoadingInv] = useState(false);
  const [give, setGive] = useState<Set<string>>(new Set());
  const [get, setGet] = useState<Set<string>>(new Set());
  const [savedPicks, setSavedPicks] = useState<string[]>([]);
  const [ready, setReady] = useState(false);
  const [editor, setEditor] = useState<"mine" | "capture" | null>(null);
  const [libraryOpen, setLibraryOpen] = useState(false);
  const [confirmClear, setConfirmClear] = useState(false);
  const [openPost, setOpenPost] = useState<string | null>(null);
  const [imports, setImports] = useState<Map<string, ImportState>>(new Map());
  /** Post content key -> Discord message link, from extension deliveries. */
  const [links, setLinks] = useState<ReadonlyMap<string, string>>(
    () => new Map(),
  );
  const [verified, setVerified] = useState<Map<string, VerificationState>>(
    new Map(),
  );
  const [building, setBuilding] = useState(false);
  const [sort, setSort] = useState<"popular" | "member" | "price">("popular");
  /**
   * The want list a Discord search ran on. Not a filter: its cards are pinned
   * to the front of "Their objekts" and marked, and every other card the
   * capture found stays in the grid behind them.
   */
  const [spotlight, setSpotlight] = useState("");
  /** Bumped on each delivery to glow the search bar once more. */
  const [searchNudge, setSearchNudge] = useState(0);
  const [columns, setColumns] = useState<number>(DEFAULT_COLUMNS);
  const [storedCount, setStoredCount] = useState(0);
  const [seen, setSeen] = useState<ReadonlySet<SeenId>>(EMPTY_SEEN);
  const [hideSeen, setHideSeen] = useState(true);
  // Hidden until the stored choice is read, so a dismissed card never flashes.
  // messageKey -> the SHA-256 ids that identify this post and its author.
  const [seenIds, setSeenIds] =
    useState<ReadonlyMap<string, PostSeenIds>>(EMPTY_SEEN_IDS);
  const { data: session } = useSession();
  const { installed: extensionInstalled } = useExtensionPresence();
  /** The last hunt applied here, offered to the extension while it is up. */
  const [activeHunt, setActiveHunt] = useState<HuntParams | null>(null);
  // Persisted, never rendered — a ref keeps pastes out of the render path and
  // keeps `addPaste` free of a stale closure over the previous blocks.
  const blocksRef = useRef<StoredBlock[]>([]);
  // The same for the capture list, which is rendered too but has to be current
  // inside `addPaste` even when two deliveries land before a re-render.
  const capturesRef = useRef<Capture[]>([]);
  const importStarted = useRef(new Set<string>());
  const generation = useRef(0);
  const resultsRef = useRef<HTMLElement>(null);

  /** Point everything derived from the stored posts at these. */
  const applyDesk = useCallback((blocks: StoredBlock[], next: Capture[]) => {
    blocksRef.current = blocks;
    capturesRef.current = next;
    setStoredCount(blocks.length);
    setLinks(linksOf(blocks));
    setMembership(membershipOf(blocks));
    setCaptures(next);
    // A capture that has just landed is measured against the real time, not
    // the last tick, or a four-day-old scan delivered now reads as three days.
    setNow(Date.now());
  }, []);

  useEffect(() => {
    try {
      setOffering(localStorage.getItem(OFFERING_KEY) ?? "");
      setWanting(localStorage.getItem(WANTING_KEY) ?? "");
      setTheirSearch(localStorage.getItem(THEIR_SEARCH_KEY) ?? "");
      setSpotlight(localStorage.getItem(SPOTLIGHT_KEY) ?? "");
      setNickname(localStorage.getItem(NICK_KEY) ?? "");
      const savedCols = Number(localStorage.getItem(COLS_KEY));
      if (COLUMN_CHOICES.some((choice) => choice === savedCols))
        setColumns(savedCols);
      const oldPicks: unknown = JSON.parse(
        localStorage.getItem(PICKED_KEY) ?? "[]",
      );
      if (Array.isArray(oldPicks))
        setSavedPicks(
          oldPicks.filter((key): key is string => typeof key === "string"),
        );
      setSeen(loadLocalSeen());
      setHideSeen(loadHideSeen());
      setStaleSnooze(Number(localStorage.getItem(STALE_SNOOZE_KEY)) || 0);
      localStorage.removeItem("match:transcript:v1");
    } catch {
      /* A disabled or full store still allows a session. */
    }
    // The transcript is gzipped in IndexedDB, so reading it is async. `ready`
    // gates the settings writes below until it has landed.
    let cancelled = false;
    loadDesk()
      .then((saved) => {
        if (cancelled) return;
        applyDesk(saved.blocks, saved.captures);
        // All of them, including captures turned off: parsing is the slow part
        // of a load, so doing it once is what makes a toggle instant.
        setAllMessages(
          analyzeTranscript(blocksToTranscript(saved.blocks)).messages,
        );
      })
      .finally(() => {
        if (!cancelled) setReady(true);
      });
    return () => {
      cancelled = true;
    };
  }, [applyDesk]);
  // A desk left open for days should notice, without waiting for a reload.
  useEffect(() => {
    const tick = () => {
      if (document.visibilityState === "visible") setNow(Date.now());
    };
    const timer = setInterval(tick, CLOCK_TICK_MS);
    document.addEventListener("visibilitychange", tick);
    return () => {
      clearInterval(timer);
      document.removeEventListener("visibilitychange", tick);
    };
  }, []);
  useEffect(() => {
    if (!ready) return;
    try {
      localStorage.setItem(OFFERING_KEY, offering);
      localStorage.setItem(WANTING_KEY, wanting);
      localStorage.setItem(THEIR_SEARCH_KEY, theirSearch);
      localStorage.setItem(SPOTLIGHT_KEY, spotlight);
      localStorage.setItem(NICK_KEY, nickname);
      localStorage.setItem(COLS_KEY, String(columns));
    } catch {
      /* Keep the in-memory lists usable. */
    }
  }, [ready, offering, wanting, theirSearch, spotlight, nickname, columns]);

  // Hashing is async, so ids arrive a beat after the messages do. Until then a
  // post has no id and stays visible, which is the right way round: a brief
  // flash of a hidden post beats hiding one the user never triaged. Every post,
  // not just those on the desk, so turning a capture on has nothing to wait for.
  useEffect(() => {
    let cancelled = false;
    void Promise.all(
      allMessages.map(async (message) => {
        const [post, author] = await Promise.all([
          postSeenId(message.author, message.body),
          authorSeenId(message.author),
        ]);
        return post && author
          ? ([message.key, { post, author }] as const)
          : null;
      }),
    ).then((entries) => {
      if (!cancelled) setSeenIds(new Map(entries.filter((e) => e !== null)));
    });
    return () => {
      cancelled = true;
    };
  }, [allMessages]);
  // Signing in merges both directions: what this browser knew goes up, what
  // other devices knew comes down.
  const userId = session?.user.id;
  useEffect(() => {
    if (!ready || !userId) return;
    let cancelled = false;
    void fetchRemoteSeen().then((remote) => {
      if (cancelled) return;
      const local = loadLocalSeen();
      const missing = [...local].filter((id) => !remote.has(id));
      if (missing.length) void pushRemoteSeen(missing);
      const merged = new Set([...local, ...remote]);
      saveLocalSeen(merged);
      setSeen(merged);
    });
    return () => {
      cancelled = true;
    };
  }, [ready, userId]);

  /**
   * File a transcript as a capture: `source`, or one added by hand. Returns how
   * many posts it held.
   */
  const addPaste = useCallback(
    (
      text: string,
      messageLinks: Record<string, string> = {},
      source: NewCapture = manualCapture(Date.now()),
    ): number => {
      const parsed = analyzeTranscript(text);
      if (!parsed.messages.length) {
        toast.error(
          "No trade posts found. Include the message text and Discord name/time lines when available.",
        );
        return 0;
      }
      // Dedupe before storing: overlapping captures are the norm, and traders
      // repost the same list constantly.
      const incoming = readBlocks(text);
      const fresh = countNewPosts(blocksRef.current, incoming);
      // Text added twice is not a second capture. A search that found nothing
      // new still is: that it ran, and when, is the whole point of it.
      if (source.kind === "manual" && fresh === 0) {
        setEditor(null);
        toast.info("Those posts are already in your captures.");
        return parsed.messages.length;
      }
      setAllMessages((previous) => mergeTranscripts(previous, parsed.messages));
      const blocks = mergeBlocks(
        blocksRef.current,
        text,
        messageLinks,
        source.id,
      );
      const { captures: added, replaced } = addCapture(
        capturesRef.current,
        source,
        incoming,
        fresh,
      );
      const next = settleCaptures(added, blocks);
      applyDesk(blocks, next);
      void saveDesk(blocks, next).then((stored) => {
        if (!stored)
          toast.warning(
            "This capture is available for this session, but could not be saved in your browser.",
          );
      });
      setEditor(null);
      if (parsed.orphanLines)
        toast.warning(
          `Ignored ${parsed.orphanLines} lines above the first Discord name.`,
        );
      const saved = next.find((capture) => capture.id === source.id);
      if (saved)
        toast.success(
          `Saved capture: ${captureLabel(saved)}, ${parsed.messages.length} posts.`,
          { description: formatCoverage(saved) ?? undefined },
        );
      if (replaced.length)
        toast.info(
          `Turned off ${replaced.length === 1 ? "an older capture" : `${replaced.length} older captures`} of the same search.`,
        );
      return parsed.messages.length;
    },
    [applyDesk],
  );
  const saveManual = (text: string, name: string) => {
    addPaste(text, {}, manualCapture(Date.now(), name));
  };
  const importFiles = async (files: File[], name: string) => {
    try {
      saveManual(
        (await Promise.all(files.map((file) => file.text()))).join("\n"),
        name,
      );
    } catch {
      toast.error("Could not read those text files.");
    }
  };
  /** Bumped per load, so only the latest request lands. */
  const inventoryLoad = useRef(0);
  const loadInventory = useCallback(
    async (name: string, { quiet = false }: { quiet?: boolean } = {}) => {
      const nick = name.trim();
      if (!nick) return;
      const load = ++inventoryLoad.current;
      setLoadingInv(true);
      try {
        const entries = await fetchInventoryByNickname(nick);
        if (load !== inventoryLoad.current) return;
        setOwned(entries);
        setGive(new Set());
        try {
          localStorage.setItem(INVENTORY_KEY, nick);
        } catch {
          /* Loaded for this visit only. */
        }
        if (quiet) return;
        setEditor(null);
        toast.success(`Loaded ${entries.length} objekts for ${nick}.`);
      } catch (error) {
        if (load !== inventoryLoad.current) return;
        const reason =
          error instanceof Error ? error.message : "Could not load inventory.";
        toast.error(
          quiet ? `Could not reload ${nick}’s inventory. ${reason}` : reason,
        );
      } finally {
        if (load === inventoryLoad.current) setLoadingInv(false);
      }
    },
    [],
  );

  // Reload the inventory from the last visit — fresh, since trades move cards
  // — without a toast. Declared before the handoff and hunt effects so a
  // nickname they bring is the later request, and wins.
  useEffect(() => {
    if (!ready) return;
    let nick: string | null = null;
    try {
      nick = localStorage.getItem(INVENTORY_KEY);
    } catch {
      /* No stored inventory to reload. */
    }
    if (nick) void loadInventory(nick, { quiet: true });
  }, [ready, loadInventory]);

  // Posts handed over by the capture extension, which injects a script into
  // this tab rather than making the user download and re-import a file. The
  // protocol and the reason for the handshake are in `extension-handoff.ts`.
  const ownedCount = useRef(0);
  ownedCount.current = owned.length;
  useEffect(() => {
    if (!ready) return;
    const handled = new Map<string, number>();
    const post = (message: PageMessage) =>
      window.postMessage(message, window.location.origin);
    const onMessage = (event: MessageEvent) => {
      // Only this window: an injected script posts as the page itself, while
      // a frame or an opener on another origin cannot pass both checks.
      if (event.source !== window || event.origin !== window.location.origin)
        return;
      const message = readExtensionMessage(event.data);
      if (!message) return;
      if (message.type === "hello") {
        post({ source: PAGE_SOURCE, type: "ready" });
        return;
      }
      // Presence and hunt replies are the bridge's, handled where they are
      // asked for (`use-extension-presence`, `send-hunt`).
      if (message.type !== "import") return;
      let posts = handled.get(message.id);
      if (posts === undefined) {
        const source = deliveredCapture(message, Date.now());
        if (!source) {
          // Answered, or the extension sits waiting on a tab that said nothing.
          handled.set(message.id, 0);
          post({
            source: PAGE_SOURCE,
            type: "received",
            id: message.id,
            posts: 0,
          });
          toast.error(
            "Those posts were only scrolled past, so they weren’t added. Run a search in Objekt Match to capture posts.",
          );
          return;
        }
        posts = addPaste(message.transcript, message.links, source);
        handled.set(message.id, posts);
        // Every new delivery opens its own search, including in an existing
        // desk tab with old selections. The search is pinned rather than
        // filtered: showing only what was searched for hid everything else
        // the same posts offered. Saved personal wants stay separate.
        const searched = message.wants.trim().replace(/\s*\n\s*/g, ", ");
        setTheirSearch("");
        setSpotlight(searched);
        if (searched) setSearchNudge((n) => n + 1);
        setMode("wtt");
        setGive(new Set());
        setGet(new Set());
        if (message.wants.trim())
          setWanting((previous) =>
            previous.trim() ? previous : message.wants,
          );
        const nick = message.nickname.trim();
        if (nick) {
          setNickname(nick);
          if (!ownedCount.current) void loadInventory(nick);
        }
      }
      post({ source: PAGE_SOURCE, type: "received", id: message.id, posts });
    };
    window.addEventListener("message", onMessage);
    post({ source: PAGE_SOURCE, type: "ready" });
    return () => window.removeEventListener("message", onMessage);
  }, [ready, addPaste, loadInventory]);

  /**
   * Open a hunt: a one-shot search handed over from a grid ("what am I
   * missing") via `/match?hunt=1…`. Mirrors the extension delivery above —
   * a new search, fresh selections — but leaves the saved want list alone.
   * Offers only replace the typed haves in WTT; a WTB hunt never assumes the
   * user will give anything up.
   */
  const applyHunt = useCallback(
    (hunt: HuntParams) => {
      setMode(hunt.mode);
      setSort(hunt.mode === "wtb" ? "price" : "popular");
      setTheirSearch(hunt.wants.join(", "));
      setSpotlight("");
      setGive(new Set());
      setGet(new Set());
      if (hunt.mode === "wtt") setOffering(hunt.offers.join("\n"));
      const nick = hunt.nickname.trim();
      if (nick) {
        setNickname(nick);
        if (!ownedCount.current) void loadInventory(nick);
      }
      setActiveHunt(hunt.wants.length ? hunt : null);
      track("match_hunt_applied", {
        mode: hunt.mode,
        wants: hunt.wants.length,
        offers: hunt.offers.length,
      });
    },
    [loadInventory],
  );

  /** A hunt saved on the account, opened exactly like a hunt URL. */
  const applySavedHunt = useCallback(
    (saved: SavedHuntView) => {
      applyHunt({
        mode: saved.mode,
        wants: saved.wants,
        offers: saved.offers,
        nickname: saved.nickname,
      });
      track("hunt_applied", { source: "saved" });
    },
    [applyHunt],
  );

  // Applied only once `ready` is true so it lands after the localStorage
  // restore, then stripped from the URL so a reload keeps the user's edits.
  useEffect(() => {
    if (!ready) return;
    const hunt = readHuntParams(new URLSearchParams(window.location.search));
    if (!hunt) return;
    window.history.replaceState(
      window.history.state,
      "",
      stripHuntParams(window.location.href),
    );
    applyHunt(hunt);
  }, [ready, applyHunt]);

  // The posts of the captures turned on. Everything below reads this, so a
  // capture turned off leaves the grids and the trader list alike.
  const messages = useMemo(() => {
    const hidden = hiddenPosts(membership, captures);
    return hidden.size
      ? allMessages.filter((message) => !hidden.has(message.key))
      : allMessages;
  }, [allMessages, membership, captures]);
  const captureCounts = useMemo(
    () => postCounts(membership.values()),
    [membership],
  );
  const stale = useMemo(() => staleCaptures(captures, now), [captures, now]);
  const mine = useMemo(
    () =>
      keyedItems([
        ...owned.map(
          (item): ParsedItem => ({
            member: item.member,
            season: item.season,
            collectionNo: collectionCode(item),
            raw: item.collectionId,
          }),
        ),
        ...parseOffering(offering),
      ]),
    [owned, offering],
  );
  const savedWants = useMemo(
    () => keyedItems(parseOffering(wanting)),
    [wanting],
  );
  const enriched = useMemo(
    () =>
      messages.map((message) => {
        const state = imports.get(message.key);
        if (state?.status !== "loaded") return message;
        return {
          ...message,
          haves: [
            ...keyedItems([
              ...message.haves,
              ...state.imports.flatMap((list) =>
                list.items.map(externalItemToParsed),
              ),
            ]).values(),
          ],
        };
      }),
    [messages, imports],
  );
  // A trader's updated list replaces the one it updated before anything is
  // hidden, so marking the newest handled cannot bring an older copy back.
  const current = useMemo(
    () => latestDeskPosts(indexDeskPosts(enriched)),
    [enriched],
  );
  // Triaged posts and muted traders drop out of the whole desk, not just the
  // contact list: a post the user has dealt with should not keep contributing
  // cards to the grids either.
  const indexed = useMemo(() => {
    if (!hideSeen) return current;
    return current.filter((post) => {
      const ids = seenIds.get(post.message.key);
      if (!ids) return true;
      return !seen.has(ids.post) && !seen.has(ids.author);
    });
  }, [current, hideSeen, seen, seenIds]);
  const hiddenCount = current.length - indexed.length;
  // Only while the panel is open: nothing else reads it, and it walks every post
  // of every capture. A post the user has dealt with is not a lead any more, so
  // it stops counting, the same as on the desk.
  const tradersByCapture = useMemo(() => {
    if (!libraryOpen) return NO_TRADERS;
    const open = hideSeen
      ? allMessages.filter((message) => {
          const ids = seenIds.get(message.key);
          return !ids || (!seen.has(ids.post) && !seen.has(ids.author));
        })
      : allMessages;
    return captureTraders(captures, open, membership, wanting);
  }, [
    libraryOpen,
    hideSeen,
    allMessages,
    seenIds,
    seen,
    captures,
    membership,
    wanting,
  ]);
  const allTheirItems = useMemo(() => {
    const items = new Map(savedWants);
    for (const post of indexed)
      for (const [key, item] of post.haves) items.set(key, item);
    return items;
  }, [indexed, savedWants]);
  const activeGive = useMemo(
    () => new Set([...give].filter((key) => mine.has(key))),
    [give, mine],
  );
  const theirQuery = useMemo(() => parseDeskQuery(theirSearch), [theirSearch]);
  const spotlightQuery = useMemo(
    () => (spotlight.trim() ? parseDeskQuery(spotlight) : null),
    [spotlight],
  );
  const searchingTheirCards = mode !== "wts" && theirSearch.trim().length > 0;
  const matchesTheirSearch = useCallback(
    (post: DeskPost) =>
      !searchingTheirCards ||
      [...post.haves.values()].some((item) =>
        matchesDeskQuery(item, theirQuery),
      ),
    [searchingTheirCards, theirQuery],
  );
  // Posts matching both sides' picks: the traders to contact.
  const candidates = useMemo(
    () =>
      selectDeskPosts(indexed, mode, activeGive, get).filter(
        matchesTheirSearch,
      ),
    [indexed, mode, activeGive, get, matchesTheirSearch],
  );
  // Each grid is narrowed only by the picks on the other side. Narrowing it by
  // its own picks too made every card picked there hide or zero the rest of
  // that same grid — pick a card nobody wants and every count went to 0.
  const mineCandidates = useMemo(
    () =>
      selectDeskPosts(indexed, mode, EMPTY_KEYS, get).filter(
        matchesTheirSearch,
      ),
    [indexed, mode, get, matchesTheirSearch],
  );
  const theirCandidates = useMemo(
    () =>
      selectDeskPosts(indexed, mode, activeGive, EMPTY_KEYS).filter(
        matchesTheirSearch,
      ),
    [indexed, mode, activeGive, matchesTheirSearch],
  );
  // The whole mode pool, ignoring every pick: the tie-break for card order and
  // the lowest price in wtb.
  const pool = useMemo(
    () => selectDeskPosts(indexed, mode, EMPTY_KEYS, EMPTY_KEYS),
    [indexed, mode],
  );
  const poolDemand = useMemo(() => collectDeskCards(pool, "wants"), [pool]);
  const poolSupply = useMemo(() => collectDeskCards(pool, "haves"), [pool]);
  const offered = useMemo(
    () => collectDeskCards(theirCandidates, "haves"),
    [theirCandidates],
  );
  const demanded = useMemo(
    () => collectDeskCards(mineCandidates, "wants"),
    [mineCandidates],
  );
  // "Your side": most wants first.
  const myCards = useMemo(
    () =>
      byTraders(
        [...mine].flatMap(([key, item]): DeskCard[] => {
          const posts = demanded.get(key)?.posts ?? [];
          if (
            mode === "wtt" &&
            get.size > 0 &&
            posts.length === 0 &&
            !activeGive.has(key)
          )
            return [];
          return [{ key, item, posts }];
        }),
        poolDemand,
      ),
    [mine, demanded, poolDemand, activeGive, get, mode],
  );
  // "From your captures": most haves first, unless another sort is chosen,
  // with the Discord search's cards pinned ahead of the rest either way.
  const sortedTheirCards = useMemo(() => {
    const ranked = byTraders([...offered.values()], poolSupply);
    if (sort === "member")
      return ranked.sort((a, b) =>
        deskLabel(a.item).localeCompare(deskLabel(b.item), undefined, {
          numeric: true,
        }),
      );
    if (sort === "price" && mode === "wtb") {
      const price = (card: DeskCard) =>
        Math.min(
          ...(poolSupply.get(card.key)?.posts ?? card.posts).map(
            (post) =>
              askingPrice(post.message.pricing, card.key)?.amount ??
              Number.POSITIVE_INFINITY,
          ),
        );
      const prices = new Map(ranked.map((card) => [card.key, price(card)]));
      // Stable, so equal prices keep the most-haves order.
      return ranked.sort((a, b) => {
        const pa = prices.get(a.key) ?? Number.POSITIVE_INFINITY;
        const pb = prices.get(b.key) ?? Number.POSITIVE_INFINITY;
        return pa === pb ? 0 : pa < pb ? -1 : 1;
      });
    }
    return ranked;
  }, [offered, poolSupply, sort, mode]);
  const theirCards = useMemo(
    () => pinMatches(sortedTheirCards, spotlightQuery),
    [sortedTheirCards, spotlightQuery],
  );
  const pinnedKeys = useMemo(
    () =>
      new Set(
        spotlightQuery
          ? theirCards
              .filter((card) => matchesDeskQuery(card.item, spotlightQuery))
              .map((card) => card.key)
          : [],
      ),
    [theirCards, spotlightQuery],
  );
  const contactPosts = useMemo(
    () =>
      candidates
        .filter((post) => {
          if (mode === "wtb") return post.haves.size > 0;
          return [...post.wants.keys()].some((key) => mine.has(key));
        })
        .sort((a, b) => {
          const score = (post: DeskPost) =>
            [...post.wants.keys()].filter((key) => mine.has(key)).length;
          const offersSearched = (post: DeskPost) =>
            spotlightQuery &&
            [...post.haves.values()].some((item) =>
              matchesDeskQuery(item, spotlightQuery),
            )
              ? 1
              : 0;
          return offersSearched(b) - offersSearched(a) || score(b) - score(a);
        }),
    [candidates, mine, mode, spotlightQuery],
  );
  // What the summary explains: the typed search, or else the Discord search
  // pinned from a handoff. The pinned one filters nothing, so its counts are
  // taken from the posts that offer one of its cards.
  const focus = searchingTheirCards
    ? theirQuery
    : mode !== "wts"
      ? spotlightQuery
      : null;
  const offersFocus = (post: DeskPost) =>
    !!focus &&
    [...post.haves.values()].some((item) => matchesDeskQuery(item, focus));
  // Kept to one plain line, in the bar above both columns: inside a column it
  // pushed that side's cards out of line with the other's.
  const matched = focus
    ? traderCount(
        (mode === "wtb" ? candidates : contactPosts).filter(offersFocus),
      )
    : 0;
  const found = mode === "wtb" ? "seller" : "matched trade";
  const searchSummary = !focus
    ? null
    : loadingInv && mode === "wtt"
      ? "Checking your inventory…"
      : mode === "wtt" && mine.size === 0
        ? "Add your objekts to find matched trades."
        : matched === 0
          ? `No ${found}s for your search.`
          : `${matched} ${found}${matched === 1 ? "" : "s"} for your search.`;
  /** The summary is about the pinned Discord search, not a typed one. */
  const summaryIsSpotlight = !!searchSummary && !searchingTheirCards;
  const linkedPosts = useMemo(
    () => indexed.filter((post) => post.message.listLinks.length > 0),
    [indexed],
  );
  const linkedListCount = useMemo(
    () =>
      linkedPosts.reduce(
        (count, post) => count + post.message.listLinks.length,
        0,
      ),
    [linkedPosts],
  );
  const linkedListProgress = useMemo(() => {
    let loading = 0;
    let loaded = 0;
    let failed = 0;
    for (const post of linkedPosts) {
      const state = imports.get(post.message.key);
      if (!state) continue;
      if (state.status === "loading") loading += state.links.length;
      else {
        loaded += state.imports.length;
        failed += state.errors.length;
      }
    }
    return { loading, loaded, failed };
  }, [imports, linkedPosts]);
  const linkedListRemaining =
    linkedListCount - linkedListProgress.loaded - linkedListProgress.failed;
  const images = useMemo(() => {
    const map = new Map<string, string>();
    for (const item of owned) {
      const key = objektKey(item);
      if (key && item.thumbnailImage) map.set(key, item.thumbnailImage);
    }
    for (const state of imports.values())
      if (state.status === "loaded")
        for (const list of state.imports)
          for (const item of list.items) {
            const key = objektKey(item);
            if (key && item.imageUrl) map.set(key, item.imageUrl);
          }
    return map;
  }, [owned, imports]);

  /** Load every linked public list, four posts at a time. */
  const loadAllLinkedLists = useCallback((posts: DeskPost[]) => {
    const pending = posts.filter(
      (post) =>
        post.message.listLinks.length > 0 &&
        !importStarted.current.has(post.message.key),
    );
    if (!pending.length) return;
    for (const post of pending) importStarted.current.add(post.message.key);
    setImports((previous) => {
      const next = new Map(previous);
      for (const post of pending)
        next.set(post.message.key, {
          status: "loading",
          links: post.message.listLinks,
        });
      return next;
    });
    const version = generation.current;
    let paused = false;
    const deferred: DeskPost[] = [];
    const load = async (post: DeskPost) => {
      const results = await Promise.allSettled(
        post.message.listLinks.map(async (link) => {
          const response = await fetch(
            `/api/external-lists?url=${encodeURIComponent(link.url)}`,
          );
          if (response.status === 429 || response.status === 503)
            throw new ListImportsPausedError();
          const data = await response.json();
          if (!response.ok)
            throw new Error(data.error ?? "Could not import list.");
          return data as ExternalListImport;
        }),
      );
      if (generation.current !== version) return;
      // A list the server declined to fetch isn't unavailable, just not yet.
      // Hand the whole post back; any of its lists that did load are cached
      // server-side, so the retry costs nothing extra.
      if (
        results.some(
          (result) =>
            result.status === "rejected" &&
            result.reason instanceof ListImportsPausedError,
        )
      ) {
        paused = true;
        deferred.push(post);
        return;
      }
      const loaded: ExternalListImport[] = [];
      const errors: { link: ExternalListLink; message: string }[] = [];
      results.forEach((result, i) => {
        if (result.status === "fulfilled") loaded.push(result.value);
        else
          errors.push({
            link: post.message.listLinks[i],
            message:
              result.reason instanceof Error
                ? result.reason.message
                : "Could not import list.",
          });
      });
      setImports((previous) =>
        new Map(previous).set(post.message.key, {
          status: "loaded",
          links: post.message.listLinks,
          imports: loaded,
          errors,
        }),
      );
    };
    let next = 0;
    const worker = async () => {
      while (!paused && next < pending.length) await load(pending[next++]);
    };
    void Promise.all(
      Array.from({ length: Math.min(4, pending.length) }, worker),
    ).then(() => {
      if (!paused || generation.current !== version) return;
      // Posts that were declined or never started go back to "not loaded",
      // which brings back the button to load the rest.
      const retry = [...deferred, ...pending.slice(next)];
      for (const post of retry) importStarted.current.delete(post.message.key);
      setImports((previous) => {
        const cleared = new Map(previous);
        for (const post of retry) cleared.delete(post.message.key);
        return cleared;
      });
      toast.error("List imports are busy. Try again in a minute.");
    });
  }, []);

  const checkInventory = async (post: DeskPost) => {
    const nick = post.message.nickname;
    if (!nick || verified.get(nick)?.status === "pending") return;
    const version = generation.current;
    setVerified((prev) => new Map(prev).set(nick, { status: "pending" }));
    try {
      const inventory = await fetchInventoryForVerification(nick);
      if (version === generation.current)
        setVerified((prev) =>
          new Map(prev).set(
            nick,
            buildVerification(post.message.haves, inventory),
          ),
        );
    } catch (error) {
      if (version === generation.current)
        setVerified((prev) =>
          new Map(prev).set(nick, {
            status: "failed",
            reason:
              error instanceof Error
                ? error.message
                : "Could not check inventory.",
          }),
        );
    }
  };
  const clearCaptures = () => {
    generation.current++;
    importStarted.current.clear();
    setAllMessages([]);
    applyDesk([], []);
    void clearBlocks();
    setImports(new Map());
    setVerified(new Map());
    setGive(new Set());
    setGet(new Set());
    setSavedPicks([]);
    setTheirSearch("");
    setOpenPost(null);
    setConfirmClear(false);
    try {
      localStorage.removeItem(PICKED_KEY);
    } catch {
      /* Session already cleared. */
    }
  };
  const setCaptureList = (next: Capture[]) => {
    capturesRef.current = next;
    setCaptures(next);
    void saveCaptures(next);
  };
  const toggleCapture = (id: string) =>
    setCaptureList(
      capturesRef.current.map((capture) =>
        capture.id === id ? { ...capture, active: !capture.active } : capture,
      ),
    );
  const renameOne = (id: string, name: string) =>
    setCaptureList(renameCapture(capturesRef.current, id, name));
  const turnOffStale = () => {
    const old = new Set(stale.map((capture) => capture.id));
    setCaptureList(
      capturesRef.current.map((capture) =>
        old.has(capture.id) ? { ...capture, active: false } : capture,
      ),
    );
  };
  const removeCapture = (capture: Capture) => {
    const previous = {
      blocks: blocksRef.current,
      captures: capturesRef.current,
      messages: allMessages,
    };
    const blocks = dropCapture(previous.blocks, capture.id);
    const next = settleCaptures(
      previous.captures.filter((entry) => entry.id !== capture.id),
      blocks,
    );
    const kept = membershipOf(blocks);
    setAllMessages((current) =>
      current.filter((message) => kept.has(message.key)),
    );
    applyDesk(blocks, next);
    void saveDesk(blocks, next);
    toast.success(`Removed ${captureLabel(capture)}.`, {
      action: {
        label: "Undo",
        onClick: () => {
          setAllMessages(previous.messages);
          applyDesk(previous.blocks, previous.captures);
          void saveDesk(previous.blocks, previous.captures);
        },
      },
    });
  };
  const snoozeStale = () => {
    const until = Date.now() + STALE_SNOOZE_MS;
    setStaleSnooze(until);
    try {
      localStorage.setItem(STALE_SNOOZE_KEY, String(until));
    } catch {
      /* It will simply ask again on the next visit. */
    }
  };
  /**
   * Send the user to Discord to search. A want list goes along when there is
   * one, so the panel opens ready to run it; it only ever opens ready, since
   * searching Discord stays the user's own click.
   */
  const startSearch = async (wants: string[], source: string) => {
    const opened = wants.length
      ? await sendHuntToExtension(
          { mode: "wtt", wants, offers: [], nickname: nickname.trim() },
          { source },
        )
      : await openExtensionPanel();
    if (!opened)
      toast.error("Objekt Match didn’t answer.", {
        description: "Open it from your browser’s toolbar on Discord.",
        action: {
          label: "Open Discord",
          onClick: () =>
            window.open("https://discord.com/app", "_blank", "noopener"),
        },
      });
    return opened;
  };
  const rescan = async (targets: readonly Capture[]) => {
    snoozeStale();
    if (!extensionInstalled) {
      setEditor("capture");
      return;
    }
    track("match_rescan", { captures: targets.length });
    await startSearch(rescanWants(targets), "rescan");
  };
  const markSeen = (messageKey: string, kind: SeenKind) => {
    const ids = seenIds.get(messageKey);
    if (!ids) return;
    const id = kind === "author" ? ids.author : ids.post;
    const next = new Set(seen).add(id);
    setSeen(next);
    saveLocalSeen(next);
    if (userId) void pushRemoteSeen([id]);
    toast.success(
      kind === "author" ? "Trader muted." : "Post marked as handled.",
      {
        action: {
          label: "Undo",
          onClick: () => {
            const undone = new Set(next);
            undone.delete(id);
            setSeen(undone);
            saveLocalSeen(undone);
            if (userId) void dropRemoteSeen([id]);
          },
        },
      },
    );
  };
  const clearSeen = () => {
    setSeen(EMPTY_SEEN);
    saveLocalSeen(EMPTY_SEEN);
    if (userId) void clearRemoteSeen();
  };
  const toggleHideSeen = () => {
    const next = !hideSeen;
    setHideSeen(next);
    saveHideSeen(next);
  };
  const changeMode = (next: DeskMode) => {
    setMode(next);
    setGive(new Set());
    setGet(new Set());
    setSort(next === "wtb" ? "price" : "popular");
  };
  const toggleGive = (key: string) =>
    setGive((previous) => toggle(previous, key));
  const toggleGet = (key: string) =>
    setGet((previous) => toggle(previous, key));
  const useSavedWants = () => {
    setGet(
      new Set([
        ...savedWants.keys(),
        // A want for "A101" takes a reprint too, where someone has one.
        ...[...savedWants.keys()]
          .flatMap(cardKeysAnswering)
          .filter((key) => allTheirItems.has(key)),
        ...savedPicks.filter((key) => allTheirItems.has(key)),
      ]),
    );
    setEditor(null);
  };
  const saveSelection = async () => {
    const items = [...get].flatMap((key) =>
      allTheirItems.get(key) ? [allTheirItems.get(key) as ParsedItem] : [],
    );
    if (!items.length) return;
    setBuilding(true);
    try {
      const wants = await resolveForPoster(items);
      const stash = encodeGridTradeStash({
        username: "",
        cosmoId: nickname.trim(),
        haves: [],
        wants,
        date: new Date().toLocaleDateString("en-GB"),
        haveTitle: "Have",
        wantTitle: "Want",
      });
      window.location.href = `${sectionHref("/list")}?prefill=grid#${GRID_TRADE_HASH_PARAM}=${stash}`;
    } catch {
      toast.error("Could not create the list draft.");
      setBuilding(false);
    }
  };
  const focusedMatch = useMemo(() => {
    const message = enriched.find((post) => post.key === openPost);
    if (!message) return null;
    const offeredMine =
      mode === "wtb"
        ? []
        : [...mine]
            .filter(([key]) => activeGive.size === 0 || activeGive.has(key))
            .map(([, item]) => item);
    return matchTranscript(
      [message],
      indexOwned(offeredMine),
      mode === "wts" ? EMPTY_KEYS : get,
    )[0];
  }, [enriched, openPost, mine, activeGive, get, mode]);
  // The open panel takes a third of the width, and the chosen number of cards
  // squeezed into what is left leaves them too narrow to read.
  const gridColumns = libraryOpen
    ? Math.min(columns, COLUMNS_BESIDE_PANEL)
    : columns;
  const selectionCount = activeGive.size + get.size;
  const pickLabel = (items: ReadonlyMap<string, ParsedItem>, key: string) => {
    const item = items.get(key);
    return item ? deskLabel(item) : key.split("|").join(" ");
  };
  const picks = [
    ...[...activeGive].map((key) => ({
      key: `give:${key}`,
      label: pickLabel(mine, key),
      remove: () => toggleGive(key),
    })),
    ...[...get].map((key) => ({
      key: `get:${key}`,
      label: pickLabel(allTheirItems, key),
      remove: () => toggleGet(key),
    })),
  ];
  const scrollToResults = () => {
    const calm = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    resultsRef.current?.scrollIntoView({
      block: "start",
      behavior: calm ? "auto" : "smooth",
    });
  };
  const needsInventory = mode !== "wtb" && mine.size === 0;
  // No posts yet: nothing below the header means anything, so the page shows
  // the getting-started steps instead (see MatchOnboarding).
  // Every post, not the ones showing: with all captures off the desk is empty,
  // but the switches to turn one back on have to stay on screen.
  const onboarding = allMessages.length === 0;
  const trySample = () => {
    if (!mine.size) setOffering("JiYeon CC102\nXinyu CC101\nNien CC301");
    addPaste(SAMPLE, {}, manualCapture(Date.now(), "Sample posts"));
  };
  const matchesLabel =
    contactPosts.length === 0
      ? mode === "wtb"
        ? "No sellers for these cards"
        : "No matches for these cards"
      : mode === "wtb"
        ? `${contactPosts.length} seller${contactPosts.length === 1 ? "" : "s"} found`
        : `${contactPosts.length} match${contactPosts.length === 1 ? "" : "es"} found`;
  const contactTitle =
    mode === "wts"
      ? "Buyers for your objekts"
      : mode === "wtb"
        ? "Sellers to contact"
        : "Traders to contact";
  const contactProps = {
    posts: contactPosts,
    mode,
    mine,
    give: activeGive,
    get,
    onOpen: setOpenPost,
    images,
    wanted: new Set([
      ...[...savedWants.keys()].flatMap(cardKeysAnswering),
      ...savedPicks,
    ]),
    onCheck: checkInventory,
    verified,
    onMarkSeen: markSeen,
    canMarkSeen: seenIds.size > 0,
    search: searchingTheirCards ? theirQuery : spotlightQuery,
    links,
    emptyText:
      searchSummary ??
      (mode === "wtt" && mine.size === 0
        ? "Add your objekts to check who wants something you own."
        : undefined),
  };
  // Lowest asking price for a card in "Their objekts" — wtb only, where a
  // price matters more than a trader count. Every other mode badges the
  // count instead; see `theirBadge` below.
  const priceCaption = (card: DeskCard) => {
    const prices = card.posts
      .flatMap((post) => {
        const price = askingPrice(post.message.pricing, card.key);
        return price ? [price] : [];
      })
      .sort((a, b) => a.amount - b.amount);
    return prices[0] ? `From ${formatPrice(prices[0])}` : "Ask for price";
  };
  // "My objekts": how many traders want each of the viewer's own cards — a
  // "want" badge, drawn solid.
  const traders = (card: DeskCard) => traderCount(card.posts);
  const mineBadge = (card: DeskCard): DeskBadge => {
    const count = traders(card);
    const who = mode === "wts" ? "buyer" : "trader";
    const plural = count === 1 ? "" : "s";
    const wants = count === 1 ? "wants" : "want";
    const rest = mode === "wts" ? "to buy this" : "this";
    return {
      kind: "count",
      count,
      tone: "want",
      full: `${count} ${who}${plural} ${wants} ${rest}`,
    };
  };
  // "Their objekts": how many traders have each card to offer — a "have"
  // badge, drawn as an outline. wtb
  // shows the asking price instead; a count of sellers is not what a buyer
  // is scanning for.
  const theirBadge = (card: DeskCard): DeskBadge => {
    if (mode === "wtb") return { kind: "text", text: priceCaption(card) };
    const count = traders(card);
    return {
      kind: "count",
      count,
      tone: "have",
      full: `${count} trader${count === 1 ? "" : "s"} ${count === 1 ? "has" : "have"} this`,
    };
  };

  return (
    <div
      className={`mx-auto w-full max-w-[100rem] space-y-5 px-1 pb-12 sm:px-4 ${libraryOpen ? "lg:pr-[27rem]" : ""}`}
    >
      <header className="relative isolate flex flex-wrap items-end justify-between gap-3 pt-2">
        <p
          aria-hidden
          className="pointer-events-none absolute right-0 -bottom-[0.16em] -z-10 select-none font-wide text-[clamp(4.5rem,12vw,12rem)] leading-[0.8] font-black tracking-[-0.02em] text-background [font-stretch:125%] [-webkit-text-stroke:2px_rgb(255_255_255/0.09)] [paint-order:stroke_fill]"
        >
          MATCH
        </p>
        <div>
          <h1 className="text-[2rem] leading-tight font-extrabold tracking-[-0.035em] sm:text-[2.75rem]">
            Find your next trade
          </h1>
          <p className="mt-1 text-sm text-muted-foreground">
            Capture your Discord trade channels to see who has what you’re
            missing.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          {userId && <MyHuntsMenu onApply={applySavedHunt} />}
          {/* Before any posts, the onboarding steps carry these actions. */}
          {!onboarding && (
            <>
              <Button variant="outline" onClick={() => setEditor("mine")}>
                My objekts
              </Button>
              <CaptureButton
                captures={captures}
                now={now}
                open={libraryOpen}
                onClick={() => setLibraryOpen(!libraryOpen)}
              />
              <Button onClick={() => setEditor("capture")}>
                <PlusIcon className="size-4" />
                New capture
              </Button>
            </>
          )}
        </div>
      </header>
      {ready && extensionInstalled && activeHunt && (
        <HuntSendBar hunt={activeHunt} onDismiss={() => setActiveHunt(null)} />
      )}
      {!ready ? (
        // The stored posts are still loading; don't flash either layout.
        <div className="min-h-64" />
      ) : onboarding ? (
        <MatchOnboarding
          haveCount={mine.size}
          loadingInv={loadingInv}
          extensionInstalled={extensionInstalled}
          lookingFor={theirSearch.trim()}
          onImport={() => setEditor("capture")}
          onSample={trySample}
          onAddHaves={() => setEditor("mine")}
        />
      ) : (
        <>
          <section className="space-y-3" aria-label="Trading mode">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <fieldset
                className="inline-flex gap-1"
                aria-label="Choose WTT, WTB or WTS"
              >
                {MODES.map(({ id, label, icon: Icon }) => (
                  <Button
                    key={id}
                    variant={mode === id ? "default" : "outline"}
                    aria-pressed={mode === id}
                    onClick={() => changeMode(id)}
                    className="min-w-24 rounded-[3px] font-semibold tracking-wide"
                  >
                    <Icon className="size-4" />
                    {label}
                  </Button>
                ))}
              </fieldset>
              <div className="flex flex-wrap items-center gap-3 text-sm text-muted-foreground">
                <label
                  className="flex items-center gap-2"
                  htmlFor="desk-columns"
                >
                  Per row
                  <select
                    id="desk-columns"
                    value={columns}
                    onChange={(event) => setColumns(Number(event.target.value))}
                    className="rounded-md border bg-background px-2 py-1.5 text-sm text-foreground"
                  >
                    {COLUMN_CHOICES.map((choice) => (
                      <option key={choice} value={choice}>
                        {choice}
                      </option>
                    ))}
                  </select>
                </label>
                <span>
                  {messages.length === allMessages.length
                    ? `${messages.length.toLocaleString()} posts`
                    : `${messages.length.toLocaleString()} of ${allMessages.length.toLocaleString()} posts`}
                </span>
                <button
                  type="button"
                  className="underline underline-offset-4 hover:text-foreground"
                  onClick={() => setConfirmClear(true)}
                >
                  Clear posts
                </button>
              </div>
            </div>
            <p className="text-sm text-muted-foreground">
              {MODES.find((entry) => entry.id === mode)?.hint}
            </p>
          </section>
          <div
            className="flex flex-wrap items-center justify-between gap-2 rounded-[3px] border bg-secondary px-4 py-3"
            aria-live="polite"
          >
            <div className="min-w-0 text-sm">
              {searchSummary ? (
                <div className="flex items-center gap-2">
                  <p
                    className="font-semibold"
                    data-testid="search-match-summary"
                  >
                    {searchSummary}
                  </p>
                  {summaryIsSpotlight && (
                    <button
                      type="button"
                      aria-label="Stop pinning the searched cards"
                      title="Stop pinning the searched cards"
                      className="shrink-0 rounded p-0.5 text-muted-foreground hover:text-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
                      onClick={() => setSpotlight("")}
                    >
                      <XIcon className="size-4" />
                    </button>
                  )}
                </div>
              ) : (
                <p>
                  {needsInventory ? (
                    <>
                      <span className="block font-semibold">
                        {loadingInv
                          ? "Loading your Cosmo inventory…"
                          : mode === "wtt"
                            ? "Add your haves to find mutual trades"
                            : "Add your haves to find buyers"}
                      </span>
                      <span className="text-muted-foreground">
                        {loadingInv
                          ? "Matches will update when your cards are loaded."
                          : mode === "wtt"
                            ? "Load your Cosmo inventory or type the objekts you can offer. We’ll check who offers the cards you’re looking for and wants something you own in return."
                            : "Load your Cosmo inventory or type the objekts you can sell to find buyers who want them."}
                      </span>
                    </>
                  ) : (
                    <>
                      <span className="font-semibold">
                        {contactPosts.length}{" "}
                        {mode === "wtb"
                          ? "WTS"
                          : mode === "wts"
                            ? "WTB"
                            : "WTT"}{" "}
                        post
                        {contactPosts.length === 1 ? "" : "s"}
                      </span>
                      {selectionCount
                        ? " match your selections"
                        : mode === "wtb"
                          ? " with cards for sale"
                          : " want cards you have"}
                      {searchingTheirCards && ` matching “${theirSearch}”`}.{" "}
                      {selectionCount > 1 && (
                        <span className="text-muted-foreground">
                          Each post matches at least one selected card on each
                          side.
                        </span>
                      )}
                    </>
                  )}
                </p>
              )}
              {storedCount >= MAX_BLOCKS && (
                <p className="text-muted-foreground">
                  Holding the most recent {MAX_BLOCKS.toLocaleString()} posts;
                  older ones are dropped as you capture.
                </p>
              )}
            </div>
            <div className="flex gap-2">
              {needsInventory && (
                <Button
                  size="sm"
                  disabled={loadingInv}
                  onClick={() => setEditor("mine")}
                >
                  Add my objekts
                </Button>
              )}
              {(hiddenCount > 0 || (!hideSeen && seen.size > 0)) && (
                <Button size="sm" variant="ghost" onClick={toggleHideSeen}>
                  {hideSeen
                    ? `Show ${hiddenCount} handled`
                    : "Hide handled posts"}
                </Button>
              )}
              {!hideSeen && seen.size > 0 && (
                <Button size="sm" variant="ghost" onClick={clearSeen}>
                  Clear handled list
                </Button>
              )}
              {mode !== "wts" && selectionCount === 0 && (
                <Button size="sm" variant="outline" onClick={scrollToResults}>
                  See {mode === "wtb" ? "sellers" : "traders"}
                  <ArrowDownIcon className="size-3.5" />
                </Button>
              )}
            </div>
          </div>
          <SelectionTray
            picks={picks}
            onClear={() => {
              setGive(new Set());
              setGet(new Set());
            }}
          />
          {/* Stretched, not top-aligned: the two sides are read against each
          other, and panels of different heights made that harder. Above each
          grid is only its header and search bar, the same height on both
          sides, so their rows of cards line up. */}
          <div className="grid gap-4 md:grid-cols-2">
            <section
              className="min-w-0 space-y-4 rounded-[3px] border bg-card p-4 sm:p-5"
              aria-label={mode === "wtb" ? "Buying list" : "My objekts"}
            >
              {/* Same height on both sides (a button here, a select there)
                  so the two grids' rows line up. */}
              <div className="flex min-h-9 items-center justify-between gap-2">
                <div>
                  <h2 className="text-xl font-bold tracking-tight">
                    {mode === "wtb"
                      ? "I want to buy"
                      : mode === "wts"
                        ? "I want to sell"
                        : "My objekts"}
                  </h2>
                </div>
                {mode !== "wtb" && (
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => setEditor("mine")}
                  >
                    {owned.length ? (
                      <PencilIcon className="size-4" />
                    ) : (
                      <PlusIcon className="size-4" />
                    )}
                    {owned.length ? "Change Cosmo" : "Add Cosmo"}
                  </Button>
                )}
              </div>
              {mode === "wtb" ? (
                <>
                  <div className="space-y-3 rounded-xl border border-dashed p-5 text-sm text-muted-foreground">
                    <p>You don’t need to offer any objekts to buy.</p>
                    <p>
                      Compare the prices under each seller, then use their
                      Discord name button to copy their username and arrange the
                      purchase.
                    </p>
                  </div>
                  {(savedWants.size > 0 || savedPicks.length > 0) && (
                    <Button variant="outline" onClick={useSavedWants}>
                      Use my saved wants
                    </Button>
                  )}
                  {get.size > 0 && (
                    <Button
                      variant="ghost"
                      disabled={building}
                      onClick={saveSelection}
                    >
                      {building ? "Building…" : "Save selection as a list"}
                    </Button>
                  )}
                </>
              ) : mine.size === 0 ? (
                <div className="space-y-3 py-12 text-center">
                  <p className="text-sm text-muted-foreground">
                    {mode === "wtt"
                      ? "Your haves help narrow down which traders can offer the objekts you want in return."
                      : "Add your haves to see which buyers want your objekts."}
                  </p>
                  <Button
                    disabled={loadingInv}
                    onClick={() => setEditor("mine")}
                  >
                    {loadingInv ? "Loading inventory…" : "Add my objekts"}
                  </Button>
                </div>
              ) : (
                <DeskGrid
                  cards={myCards}
                  selected={activeGive}
                  onToggle={toggleGive}
                  images={images}
                  side="mine"
                  badge={mineBadge}
                  emptyText="None of your cards match these traders’ wants. Remove a selection on the right to see your collection again."
                  columns={gridColumns}
                  poolKey={`${mode}|${mine.size}|${pool.length}`}
                />
              )}
            </section>
            <section
              className="min-w-0 space-y-4 rounded-[3px] border bg-card p-4 sm:p-5"
              aria-label={mode === "wts" ? "Cash buyers" : "Their objekts"}
            >
              <div className="flex min-h-9 flex-wrap items-center justify-between gap-2">
                <div>
                  <h2 className="text-xl font-bold tracking-tight">
                    {mode === "wts"
                      ? contactTitle
                      : mode === "wtb"
                        ? "Objekts for sale"
                        : "Their objekts"}
                  </h2>
                </div>
                {mode !== "wts" && (
                  <select
                    aria-label="Sort their objekts"
                    value={sort}
                    onChange={(event) =>
                      setSort(event.target.value as typeof sort)
                    }
                    className="rounded-md border bg-background px-2 py-1.5 text-sm"
                  >
                    <option value="popular">Most haves</option>
                    <option value="member">Member</option>
                    {mode === "wtb" && (
                      <option value="price">Lowest price</option>
                    )}
                  </select>
                )}
              </div>
              {mode === "wts" ? (
                <>
                  <p className="text-sm text-muted-foreground">
                    Cash buyers only. Copy a name to contact them in Discord.
                  </p>
                  <ContactResults {...contactProps} />
                </>
              ) : (
                <DeskGrid
                  cards={theirCards}
                  selected={get}
                  onToggle={toggleGet}
                  pinned={pinnedKeys}
                  nudge={searchNudge}
                  placeholder="Search or paste your wants · e.g. sy cc117-120"
                  images={images}
                  side="theirs"
                  search={theirSearch}
                  onSearchChange={setTheirSearch}
                  clearFilters={
                    theirSearch.trim() || activeGive.size || get.size
                      ? () => {
                          setTheirSearch("");
                          setGive(new Set());
                          setGet(new Set());
                        }
                      : undefined
                  }
                  badge={theirBadge}
                  emptyText={
                    mode === "wtb"
                      ? "No listed sale cards match. Remove a selection, open a linked list below, or capture more WTS posts."
                      : "No offers connect these selections yet. Remove a card, open a linked list below, or capture more posts."
                  }
                  columns={gridColumns}
                  poolKey={`${mode}|${pool.length}`}
                />
              )}
              {linkedPosts.length > 0 && (
                <div className="rounded-lg border bg-background px-3 py-3">
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div className="max-w-2xl space-y-1">
                      <p className="text-sm font-medium">
                        {linkedListCount} linked{" "}
                        {linkedListCount === 1 ? "list" : "lists"}
                      </p>
                      <p className="text-xs text-muted-foreground">
                        Found public Objekt.top and Apollo.cafe lists in these
                        posts. Load them to include the cards traders list there
                        and surface more possible matches.
                      </p>
                    </div>
                    {linkedListProgress.loading > 0 ? (
                      <Button size="sm" disabled>
                        <Loader2Icon className="size-4 animate-spin" />
                        Loading{" "}
                        {linkedListProgress.loaded + linkedListProgress.failed}{" "}
                        of {linkedListCount}
                      </Button>
                    ) : linkedListProgress.loaded + linkedListProgress.failed <
                      linkedListCount ? (
                      <Button
                        size="sm"
                        onClick={() => loadAllLinkedLists(linkedPosts)}
                      >
                        {linkedListProgress.loaded + linkedListProgress.failed >
                        0
                          ? `Load ${linkedListRemaining} more ${linkedListRemaining === 1 ? "list" : "lists"}`
                          : `Load all ${linkedListCount} ${linkedListCount === 1 ? "list" : "lists"}`}
                      </Button>
                    ) : (
                      <span className="text-xs text-muted-foreground">
                        {linkedListProgress.loaded}{" "}
                        {linkedListProgress.loaded === 1 ? "list" : "lists"}{" "}
                        loaded
                        {linkedListProgress.failed > 0 &&
                          ` · ${linkedListProgress.failed} unavailable`}
                      </span>
                    )}
                  </div>
                </div>
              )}
            </section>
          </div>
          {/* Picking is the end of the page's top half and the traders are a
          long scroll below it, so the next step comes to the user: it rides
          the bottom of the screen until the list it points at is reached. */}
          {mode !== "wts" && selectionCount > 0 && (
            <div className="pointer-events-none sticky bottom-4 z-30 flex justify-center">
              <Button
                size="lg"
                className="pointer-events-auto rounded-full shadow-lg"
                disabled={contactPosts.length === 0}
                onClick={scrollToResults}
              >
                {matchesLabel}
                {contactPosts.length > 0 && (
                  <ArrowDownIcon className="size-4" />
                )}
              </Button>
            </div>
          )}
          {mode !== "wts" && (
            <section
              ref={resultsRef}
              className="scroll-mt-20 space-y-4 rounded-[3px] border bg-card p-4 sm:p-5"
              aria-label={contactTitle}
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h2 className="text-xl font-bold tracking-tight">
                    {contactTitle}{" "}
                    <span className="text-muted-foreground">
                      ({contactPosts.length})
                    </span>
                  </h2>
                  <p className="mt-1 text-sm text-muted-foreground">
                    {mode === "wtb"
                      ? "Prices belong to each seller. Copy their name to arrange the purchase in Discord."
                      : "See what they want from you and browse what you could get. Review the post for ratios and conditions."}
                  </p>
                </div>
                {mode === "wtt" && get.size > 0 && (
                  <Button
                    variant="ghost"
                    size="sm"
                    disabled={building}
                    onClick={saveSelection}
                  >
                    Save wants as a list
                  </Button>
                )}
              </div>
              <ContactResults {...contactProps} />
            </section>
          )}
        </>
      )}

      <Dialog
        open={editor === "mine"}
        onOpenChange={(open) => !open && setEditor(null)}
      >
        <DialogContent className="max-h-[85vh] overflow-y-auto sm:max-w-xl">
          <DialogHeader>
            <DialogTitle>Your trade lists</DialogTitle>
            <DialogDescription>
              Add the cards you can offer. Your typed lists stay in this
              browser.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-5">
            {/* The inventory is the way in for nearly everyone, so it is the
                  field the dialog leads with; typing a list by hand is for
                  cards Cosmo does not show, and folds away like saved wants. */}
            <div className="space-y-2">
              <label htmlFor="cosmo-nickname" className="text-base font-medium">
                Load my Cosmo inventory
              </label>
              <div className="flex gap-2">
                <CosmoNicknameInput
                  id="cosmo-nickname"
                  wrapperClassName="flex-1"
                  className="h-12 px-4 text-base md:text-base"
                  placeholder="Your Cosmo nickname"
                  value={nickname}
                  onValueChange={setNickname}
                  onPick={(suggestion) =>
                    void loadInventory(suggestion.nickname)
                  }
                  enterLabel="load"
                  onKeyDown={(event) =>
                    event.key === "Enter" && void loadInventory(nickname)
                  }
                />
                <Button
                  className="h-12 px-6 text-base"
                  disabled={loadingInv || !nickname.trim()}
                  onClick={() => loadInventory(nickname)}
                >
                  {loadingInv ? (
                    <Loader2Icon className="size-4 animate-spin" />
                  ) : (
                    "Load"
                  )}
                </Button>
              </div>
              {owned.length > 0 && (
                <p className="text-xs text-muted-foreground">
                  {owned.length} loaded ·{" "}
                  <button
                    type="button"
                    className="underline"
                    onClick={() => {
                      inventoryLoad.current++;
                      setOwned([]);
                      setGive(new Set());
                      try {
                        localStorage.removeItem(INVENTORY_KEY);
                      } catch {
                        /* Nothing stored to forget. */
                      }
                    }}
                  >
                    Remove loaded inventory
                  </button>
                </p>
              )}
              {mine.size > 0 && (
                <p className="text-xs text-muted-foreground">
                  {mine.size} distinct cards available to select on your side.
                </p>
              )}
            </div>
            <details className="rounded-lg border p-3">
              <summary className="cursor-pointer text-sm font-medium">
                Type what I have instead
                {offering.trim() && (
                  <span className="font-normal text-muted-foreground">
                    {" "}
                    · {parseOffering(offering).length} typed
                  </span>
                )}
              </summary>
              <label
                htmlFor="my-haves"
                className="mt-3 block text-sm text-muted-foreground"
              >
                What I have, for cards your inventory does not show
              </label>
              <Textarea
                id="my-haves"
                className="mt-2"
                rows={5}
                placeholder={"JiYeon CC102\nXinyu CC101\nNien CC301"}
                value={offering}
                onChange={(event) => setOffering(event.target.value)}
              />
            </details>
            <details className="rounded-lg border p-3">
              <summary className="cursor-pointer text-sm font-medium">
                My saved wants (optional)
              </summary>
              <label
                htmlFor="my-wants"
                className="mt-3 block text-sm text-muted-foreground"
              >
                Save cards to compare later, or select them from the right-hand
                grid.
              </label>
              <Textarea
                id="my-wants"
                className="mt-2"
                rows={4}
                placeholder="SeoYeon CC101"
                value={wanting}
                onChange={(event) => setWanting(event.target.value)}
              />
              {mode !== "wts" && savedWants.size > 0 && (
                <Button
                  className="mt-2"
                  variant="outline"
                  size="sm"
                  onClick={useSavedWants}
                >
                  Select these wants
                </Button>
              )}
            </details>
            <Button className="w-full" onClick={() => setEditor(null)}>
              Done — show my cards
            </Button>
          </div>
        </DialogContent>
      </Dialog>
      <NewCaptureDialog
        open={editor === "capture"}
        onOpenChange={(open) => !open && setEditor(null)}
        extensionInstalled={extensionInstalled}
        initialWants={(wanting.trim() || theirSearch.trim()).replace(
          /\s*,\s*/g,
          "\n",
        )}
        onSearch={(wants) => startSearch(wants, "new-capture")}
        onSave={saveManual}
        onFiles={importFiles}
      />
      <CaptureLibrary
        open={libraryOpen}
        onOpenChange={setLibraryOpen}
        captures={captures}
        counts={captureCounts}
        traders={tradersByCapture}
        now={now}
        canRescan={extensionInstalled === true}
        onNew={() => setEditor("capture")}
        onToggle={toggleCapture}
        onRename={renameOne}
        onRemove={removeCapture}
        onRescan={(targets) => void rescan(targets)}
      />
      <PostDialog
        match={focusedMatch}
        mode={mode}
        verification={
          focusedMatch?.message.nickname
            ? verified.get(focusedMatch.message.nickname)
            : undefined
        }
        picked={get}
        onToggle={toggleGet}
        link={openPost ? links.get(openPost) : undefined}
        linkedImport={openPost ? imports.get(openPost) : undefined}
        onOpenChange={(open) => !open && setOpenPost(null)}
      />
      <StaleCapturesAlert
        open={ready && stale.length > 0 && now >= staleSnooze}
        stale={stale}
        now={now}
        extensionInstalled={extensionInstalled === true}
        onRescan={() => void rescan(stale)}
        onTurnOff={turnOffStale}
        onDismiss={snoozeStale}
      />
      <AlertDialog open={confirmClear} onOpenChange={setConfirmClear}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              Clear all {allMessages.length} posts?
            </AlertDialogTitle>
            <AlertDialogDescription>
              This removes every capture, imported lists and current selections.
              Your own typed haves and wants are kept.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Keep posts</AlertDialogCancel>
            <AlertDialogAction onClick={clearCaptures}>
              Clear posts
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
