"use client";

import { useQuery, useQueryClient } from "@tanstack/react-query";
import Link from "next/link";
import { useCallback, useMemo, useState } from "react";
import type { InventoryValueResponse } from "@/lib/inventory-value";
import { CollectionDialogProvider } from "./collection-dialog";
import { CurrencyProvider } from "./currency";
import { derive } from "./derive";
import { Portfolio } from "./portfolio";
import { PortfolioSkeleton, Reveal } from "./skeleton";
import { HiddenValue, quietLink, ValuePrivacy } from "./value-privacy";
import { ValuedAt } from "./valued-at";

class ValueError extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message);
  }
}

async function fetchValue(
  nickname: string,
  fresh = false,
): Promise<InventoryValueResponse> {
  const response = await fetch(
    `/api/inventory-value?nickname=${encodeURIComponent(nickname)}${fresh ? "&fresh=1" : ""}`,
  );
  const body = await response.json().catch(() => ({}));
  if (!response.ok) {
    throw new ValueError(body.error ?? response.statusText, response.status);
  }
  return body as InventoryValueResponse;
}

function errorText(error: unknown) {
  const status = error instanceof ValueError ? error.status : 0;
  if (status === 404) return "Cosmo user not found.";
  if (status === 429) return "Too many requests. Try again in a minute.";
  if (status === 503)
    return "Objekt data is unavailable right now. Nothing is wrong with your objekts; try again in a minute.";
  if (status === 502)
    return "Couldn't reach the market for prices right now. Try again soon.";
  return "Couldn't value this collection. Try again soon.";
}

/**
 * A collector's Value tab: what their transferable objekts are worth at
 * today's lowest asking prices (objekt.top), how sure that number is, how
 * it moved, and every collection's price in the binder underneath.
 */
export function ValueTab({
  nickname,
  address,
  enabled,
}: {
  nickname: string;
  address: string;
  /** Only value the wallet once the tab is open. */
  enabled: boolean;
}) {
  return (
    <CurrencyProvider>
      <ValueTabContent
        nickname={nickname}
        address={address}
        enabled={enabled}
      />
    </CurrencyProvider>
  );
}

function ValueTabContent({
  nickname,
  address,
  enabled,
}: {
  nickname: string;
  address: string;
  enabled: boolean;
}) {
  const queryKey = useMemo(
    () => ["inventory-value", nickname.toLowerCase()],
    [nickname],
  );
  const query = useQuery({
    queryKey,
    queryFn: () => fetchValue(nickname),
    enabled,
    // The server keeps a valued wallet for 10 minutes; so does the tab.
    staleTime: 10 * 60_000,
    retry: (count, error) =>
      count < 1 && !(error instanceof ValueError && error.status < 500),
  });
  const data = query.data;
  const d = useMemo(() => (data ? derive(data) : null), [data]);

  const queryClient = useQueryClient();
  const [refreshing, setRefreshing] = useState(false);
  const refresh = useCallback(async () => {
    setRefreshing(true);
    try {
      queryClient.setQueryData(queryKey, await fetchValue(nickname, true));
    } catch {
      // Keep the numbers already shown.
    } finally {
      setRefreshing(false);
    }
  }, [nickname, queryClient, queryKey]);

  if (query.error instanceof ValueError && query.error.status === 403) {
    return <HiddenValue nickname={nickname} />;
  }
  if (query.error && !data) {
    return (
      <div className="py-12 text-center text-muted-foreground">
        {errorText(query.error)}
      </div>
    );
  }

  return (
    <div className="space-y-3">
      {/* Outside the reveal, holding its height from the first frame, so
          the panel under it never shifts down when the value lands. */}
      <div className="flex min-h-9 flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
          <Link href="/docs/inventory-value" className={quietLink}>
            How value works
          </Link>
          <ValuePrivacy nickname={nickname} address={address} />
        </div>
        {data && (
          <ValuedAt
            at={data.valuedAt}
            refreshing={refreshing}
            onRefresh={() => void refresh()}
          />
        )}
      </div>
      <Reveal
        ready={!!(data && d)}
        skeleton={<PortfolioSkeleton nickname={nickname} />}
      >
        {data && d && (
          <CollectionDialogProvider nickname={data.nickname}>
            <Portfolio data={data} d={d} />
          </CollectionDialogProvider>
        )}
      </Reveal>
    </div>
  );
}
