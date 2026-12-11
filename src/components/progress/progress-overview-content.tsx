"use client";

import { useQuery } from "@tanstack/react-query";
import { Loader2Icon, ShareIcon } from "lucide-react";
import { usePathname, useSearchParams } from "next/navigation";
import { useCallback, useEffect, useMemo, useState } from "react";
import { toast } from "sonner";
import { ValueTab } from "@/components/inventory-value/value-tab";
import {
  defaultFilters,
  ObjektFilterBar,
  type ObjektFilterState,
} from "@/components/objekt/objekt-filter-bar";
import { Button } from "@/components/ui/button";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { useProgressOverview } from "@/hooks/use-progress-overview";
import { normalizeArtistId } from "@/lib/artist-utils";
import { storeCosmoUsername } from "@/lib/cosmo-username-storage";
import { shareOrDownloadCanvas } from "@/lib/download-canvas";
import { decodeGroupedValue } from "@/lib/filter-utils";
import { realMembersByArtist, type ValidArtist } from "@/lib/filters";
import {
  type CollectionView,
  collectionView,
  PROGRESS_VIEW,
} from "@/lib/owned-objekt-params";
import { renderProgressCardToCanvas } from "@/lib/progress/progress-card-render";
import type { ProgressRollup } from "@/lib/progress/types";
import { sectionForHostname, sectionHref } from "@/lib/sections";
import { cn } from "@/lib/utils";
import { ArtistProgress, type MemberSort } from "./artist-progress";
import { ObjektScanStatus, useScanComplete } from "./objekt-scan-status";
import {
  type ProgressNavigationState,
  ProgressSearch,
} from "./progress-search";
import { VIEW_TAB_LIST_CLASS, VIEW_TAB_TRIGGER_CLASS } from "./view-tab-styles";

interface Props {
  nickname: string;
  address: string;
}

interface MemberImagesResponse {
  images: Record<string, string>;
}

export function ProgressOverviewContent({ nickname, address }: Props) {
  // A client-side return from a member page can already have this query in
  // React Query's cache, while the incoming server-rendered route segment
  // still starts without it. Keep the first client render deterministic and
  // expose the warm cache immediately after this component mounts.
  const [clientReady, setClientReady] = useState(false);
  useEffect(() => {
    setClientReady(true);
  }, []);

  const pathname = usePathname();
  const searchParams = useSearchParams();
  const activeTab = collectionView(pathname, searchParams);

  // The progress scan is the slow one: only run it once Progress is opened.
  // Its session cache still paints a wallet already looked at.
  const overviewQuery = useProgressOverview(nickname, address, {
    enabled: activeTab === "progress",
  });
  const data = clientReady ? overviewQuery.data : undefined;
  const error = clientReady ? overviewQuery.error : null;
  // Gate the scan status on clientReady so a warm cache resolves straight to
  // the grid — the completion check should only pay off an actual wait.
  const scan = useScanComplete(
    clientReady && (overviewQuery.isLoading || !data),
  );

  // The page resolved the nickname before rendering, so it can be remembered
  // without waiting for the progress scan, which the Value tab never runs.
  const storedNickname = data?.nickname ?? nickname;
  const storedAddress = data?.address ?? address;
  useEffect(() => {
    storeCosmoUsername(storedNickname, storedAddress);
  }, [storedNickname, storedAddress]);

  const imagesQuery = useQuery<MemberImagesResponse>({
    queryKey: ["progress-member-images"],
    queryFn: async () => {
      const res = await fetch("/api/progress/member-images");
      if (!res.ok) return { images: {} };
      return res.json();
    },
    staleTime: 10 * 60_000,
  });
  const imagesData = clientReady ? imagesQuery.data : undefined;
  const memberImages = imagesData?.images ?? {};

  // The Grids tab's filters. Search and member aren't offered there (member
  // progress cards are its own member picker).
  const [progressFilters, changeProgressFilters] =
    useState<ObjektFilterState>(defaultFilters);

  const setActiveTab = useCallback(
    (next: CollectionView) => {
      // Both tabs are this one page, so only the URL changes (/@nick or
      // /@nick/grids): no navigation, and neither tab loses what it loaded.
      // Neither tab keeps anything else in the URL.
      window.history.replaceState(
        null,
        "",
        sectionHref(
          `/collection/${encodeURIComponent(nickname)}${next === "progress" ? `?view=${PROGRESS_VIEW}` : ""}`,
          { currentSection: "collect" },
        ),
      );
    },
    [nickname],
  );

  // Searching another collector from the Progress tab opens their Progress
  // tab; from Value, the default, their page as it opens.
  const buildProgressHref = useCallback((nextNickname: string) => {
    const host = sectionForHostname(window.location.hostname);
    return sectionHref(
      `/collection/${encodeURIComponent(nextNickname)}?view=${PROGRESS_VIEW}`,
      host && host !== "root" ? { currentSection: host } : undefined,
    );
  }, []);
  const [showOthers, setShowOthers] = useState(false);
  const [memberSort, setMemberSort] = useState<MemberSort>("progress");
  const [switchingTo, setSwitchingTo] = useState<ProgressNavigationState>(null);

  const filteredRollups = useMemo(() => {
    if (!data) return [];
    return data.rollups.filter((r) => {
      if (
        progressFilters.artist.length &&
        !progressFilters.artist.some((a) => normalizeArtistId(a) === r.artist)
      )
        return false;
      if (
        progressFilters.member.length &&
        !progressFilters.member.includes(r.member)
      )
        return false;
      if (
        progressFilters.season.length &&
        !progressFilters.season.some((s) => {
          const d = decodeGroupedValue(s);
          return d
            ? d.item === r.season && normalizeArtistId(d.artistId) === r.artist
            : s === r.season;
        })
      )
        return false;
      if (
        progressFilters.class.length &&
        !progressFilters.class.some((c) => {
          const d = decodeGroupedValue(c);
          return d
            ? d.item === r.class && normalizeArtistId(d.artistId) === r.artist
            : c === r.class;
        })
      )
        return false;
      if (
        progressFilters.on_offline.length &&
        !progressFilters.on_offline.includes(r.onOffline)
      )
        return false;
      return true;
    });
  }, [data, progressFilters]);

  const activeArtists = useMemo(() => {
    if (!data) return [];
    if (progressFilters.artist.length)
      return progressFilters.artist.map(normalizeArtistId);
    return [...new Set(data.rollups.map((r) => r.artist))];
  }, [data, progressFilters.artist]);

  // Group by artist → { real members, others }
  const artistGroups = useMemo(() => {
    if (!data)
      return new Map<
        string,
        {
          real: Map<string, ProgressRollup[]>;
          others: Map<string, ProgressRollup[]>;
        }
      >();
    return new Map(
      activeArtists.map((artist) => {
        const roster = realMembersByArtist[artist as ValidArtist] ?? [];
        const rosterSet = new Set(roster);
        const realMap = new Map<string, ProgressRollup[]>();
        const othersMap = new Map<string, ProgressRollup[]>();

        // Pre-populate roster members that have any data in the unfiltered set
        for (const member of roster) {
          if (
            data.rollups.some((r) => r.artist === artist && r.member === member)
          ) {
            realMap.set(member, []);
          }
        }

        // Assign filtered rollups
        for (const r of filteredRollups) {
          if (r.artist !== artist) continue;
          if (rosterSet.has(r.member)) {
            if (!realMap.has(r.member)) realMap.set(r.member, []);
            realMap.get(r.member)?.push(r);
          } else {
            if (!othersMap.has(r.member)) othersMap.set(r.member, []);
            othersMap.get(r.member)?.push(r);
          }
        }

        return [artist, { real: realMap, others: othersMap }] as const;
      }),
    );
  }, [data, filteredRollups, activeArtists]);

  const hasOthers = useMemo(
    () => [...artistGroups.values()].some((g) => g.others.size > 0),
    [artistGroups],
  );

  const [sharing, setSharing] = useState(false);
  const handleShare = useCallback(async () => {
    if (!data) return;
    const artist = activeArtists[0];
    if (!artist) return;
    setSharing(true);
    try {
      // Aggregate owned/total per member for the active artist.
      const memberAgg = new Map<string, { owned: number; total: number }>();
      for (const r of filteredRollups) {
        if (r.artist !== artist) continue;
        const agg = memberAgg.get(r.member) ?? { owned: 0, total: 0 };
        agg.owned += r.owned;
        agg.total += r.total;
        memberAgg.set(r.member, agg);
      }

      // Order by roster, then any remaining members.
      const roster = realMembersByArtist[artist as ValidArtist] ?? [];
      const ordered: { member: string; owned: number; total: number }[] = [];
      const seen = new Set<string>();
      for (const m of roster) {
        const agg = memberAgg.get(m);
        if (agg) {
          ordered.push({ member: m, ...agg });
          seen.add(m);
        }
      }
      for (const [m, agg] of memberAgg) {
        if (!seen.has(m)) ordered.push({ member: m, ...agg });
      }

      if (ordered.length === 0) {
        toast.error("Nothing to share for this filter.");
        return;
      }

      const owned = ordered.reduce((s, e) => s + e.owned, 0);
      const total = ordered.reduce((s, e) => s + e.total, 0);

      const canvas = await renderProgressCardToCanvas(
        {
          username: data.nickname,
          title: artist === "artms" ? "ARTMS" : artist,
          date: new Date().toLocaleDateString("en-US", {
            year: "numeric",
            month: "short",
            day: "numeric",
          }),
          owned,
          total,
          square: true,
          items: ordered.map((e) => ({
            thumbnailImage: memberImages[`${artist}|${e.member}`] ?? "",
            owned: true,
            caption:
              e.total > 0 ? `${Math.round((e.owned / e.total) * 100)}%` : "0%",
          })),
          verifyHandle: data.nickname,
        },
        "dark",
        Math.min(8, ordered.length),
      );
      const outcome = await shareOrDownloadCanvas(
        canvas,
        `${artist}-progress-${Date.now()}.png`,
      );
      if (outcome === "shared") toast.success("Card shared!");
      else if (outcome === "downloaded") toast.success("Card downloaded!");
    } catch (err) {
      if (err instanceof Error && err.name === "AbortError") return;
      const msg = err instanceof Error ? err.message : String(err);
      console.error("Failed to generate progress card:", err);
      toast.error(`Failed: ${msg}`);
    } finally {
      setSharing(false);
    }
  }, [data, activeArtists, filteredRollups, memberImages]);

  const showArtistLabel = activeArtists.length > 1;

  // Header and filters don't depend on the progress fetch (the title reads
  // straight off the `nickname` prop and the filter bar's options come from
  // their own always-cached hook) — render them immediately instead of
  // skeletonizing content that's already known.
  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between gap-3">
        <h1 className="text-2xl font-bold">{nickname}&apos;s Collection</h1>
        {activeTab === "progress" && (
          <Button
            size="sm"
            variant="outline"
            onClick={handleShare}
            disabled={sharing || switchingTo !== null || (clientReady && !data)}
            className="shrink-0 gap-2"
          >
            {sharing ? (
              <Loader2Icon className="h-4 w-4 animate-spin" />
            ) : (
              <ShareIcon className="h-4 w-4" />
            )}
            Share card
          </Button>
        )}
      </div>

      <div className="max-w-xl">
        <ProgressSearch
          defaultNickname={data?.nickname ?? nickname}
          showLabel={false}
          placeholder="Search another Cosmo username"
          onNavigationChange={setSwitchingTo}
          buildHref={activeTab === "progress" ? buildProgressHref : undefined}
        />
      </div>

      <Tabs
        value={activeTab}
        onValueChange={(v) => setActiveTab(v as CollectionView)}
        className="gap-4"
      >
        <TabsList variant="line" className={VIEW_TAB_LIST_CLASS}>
          <TabsTrigger value="value" className={VIEW_TAB_TRIGGER_CLASS}>
            Value
          </TabsTrigger>
          <TabsTrigger value="progress" className={VIEW_TAB_TRIGGER_CLASS}>
            Grids &amp; Progress
          </TabsTrigger>
        </TabsList>

        <div className="relative">
          <div
            className={cn(
              "space-y-4 transition-[filter,opacity] duration-200 ease-in-out motion-reduce:transition-none",
              switchingTo &&
                "pointer-events-none opacity-50 blur-[var(--reveal-blur)]",
            )}
          >
            <TabsContent value="value" className="pt-1">
              <ValueTab
                nickname={nickname}
                address={address}
                enabled={activeTab === "value"}
              />
            </TabsContent>

            <TabsContent value="progress" className="space-y-4 pt-1">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <ObjektFilterBar
                  filters={progressFilters}
                  onChange={changeProgressFilters}
                  showSearch={false}
                  showSort={false}
                  showFilterMode={false}
                  showMember={false}
                />
                <SortToggle value={memberSort} onChange={setMemberSort} />
              </div>

              {error ? (
                <div className="text-center py-12 text-muted-foreground">
                  {(error as Error & { status?: number }).status === 404
                    ? "Cosmo user not found."
                    : (error as Error & { status?: number }).status === 429
                      ? "Too many requests. Try again later."
                      : "Failed to load collection data."}
                </div>
              ) : (
                <div>
                  {/* Outlives the skeletons on purpose: the grid swaps in the
                  moment data lands, and the check draws over it before the
                  row collapses away. */}
                  {scan.visible && (
                    <div
                      className={cn(
                        "t-collapse-out",
                        scan.exiting && "is-collapsed",
                      )}
                    >
                      <div>
                        {/* The gap to the grid sits inside the clipped child so
                        it collapses with the row instead of leaving a hole. */}
                        <ObjektScanStatus
                          className="pb-4"
                          label={`Matching ${nickname}'s owned objekts…`}
                          done={scan.done}
                          longWait
                        />
                      </div>
                    </div>
                  )}

                  {!data ? (
                    <div className="space-y-3">
                      <div className="flex justify-between">
                        <div className="h-4 w-20 animate-pulse rounded bg-muted" />
                        <div className="h-4 w-56 animate-pulse rounded bg-muted" />
                      </div>
                      <div className="grid grid-cols-2 gap-3 md:grid-cols-3 lg:grid-cols-4">
                        {Array.from({ length: 8 }, (_, i) => `sk-${i}`).map(
                          (id) => (
                            <div
                              key={id}
                              className="flex flex-col gap-3 rounded-lg border border-border bg-card p-4"
                            >
                              <div className="flex items-center gap-3">
                                <div className="size-12 animate-pulse rounded-full bg-muted" />
                                <div className="flex-1 space-y-1.5">
                                  <div className="h-4 w-24 animate-pulse rounded bg-muted" />
                                  <div className="h-3 w-28 animate-pulse rounded bg-muted" />
                                </div>
                                <div className="h-6 w-14 animate-pulse rounded bg-muted" />
                              </div>
                              <div className="h-2 w-full animate-pulse rounded-full bg-muted" />
                              <div className="h-3 w-4/5 animate-pulse rounded bg-muted" />
                              <div className="h-3 w-1/4 animate-pulse rounded bg-muted" />
                            </div>
                          ),
                        )}
                      </div>
                    </div>
                  ) : (
                    <div className="t-reveal-in space-y-6">
                      {[...artistGroups.entries()].map(
                        ([artist, { real, others }]) => (
                          <ArtistProgress
                            key={artist}
                            artist={artist}
                            label={
                              showArtistLabel
                                ? artist === "artms"
                                  ? "ARTMS"
                                  : artist
                                : undefined
                            }
                            members={
                              showOthers ? new Map([...real, ...others]) : real
                            }
                            nickname={data.nickname}
                            memberImages={memberImages}
                            sort={memberSort}
                          />
                        ),
                      )}

                      {hasOthers && (
                        <button
                          type="button"
                          onClick={() => setShowOthers((v) => !v)}
                          className="text-xs text-muted-foreground hover:text-foreground transition-colors"
                        >
                          {showOthers ? "Hide others" : "Show others"}
                        </button>
                      )}
                    </div>
                  )}
                </div>
              )}
            </TabsContent>
          </div>

          {switchingTo && (
            <div className="pointer-events-none absolute inset-x-0 top-16 flex justify-center px-4">
              <ObjektScanStatus
                className="text-center [--shimmer-base:rgba(255,255,255,0.78)] [--shimmer-highlight:#ffffff] [text-shadow:0_1px_2px_rgba(0,0,0,0.78),0_0_16px_rgba(0,0,0,0.42)]"
                label={
                  switchingTo.phase === "resolving"
                    ? `Finding ${switchingTo.nickname}…`
                    : `Opening ${switchingTo.nickname}'s collection…`
                }
              />
            </div>
          )}
        </div>
      </Tabs>
    </div>
  );
}

function SortToggle({
  value,
  onChange,
}: {
  value: MemberSort;
  onChange: (next: MemberSort) => void;
}) {
  const options: [MemberSort, string][] = [
    ["progress", "Progress"],
    ["roster", "Member order"],
  ];
  return (
    <fieldset
      aria-label="Sort members"
      className="inline-flex rounded-md border border-border p-0.5"
    >
      {options.map(([v, label]) => (
        <button
          key={v}
          type="button"
          aria-pressed={value === v}
          onClick={() => onChange(v)}
          className={cn(
            "rounded-[3px] px-2.5 py-1 text-xs font-medium transition-colors",
            value === v
              ? "bg-foreground text-background"
              : "text-muted-foreground hover:text-foreground",
          )}
        >
          {label}
        </button>
      ))}
    </fieldset>
  );
}
