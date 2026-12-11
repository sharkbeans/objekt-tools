"use client";

import { useQuery } from "@tanstack/react-query";
import { useSession } from "@/lib/auth-client";

export interface CosmoLinkStatus {
  address: string;
  nickname: string | null;
  /** Their collection's value is hidden from everyone else. */
  hideValue: boolean;
}

export const COSMO_LINK_KEY = ["cosmo-link-status"];

export function useCosmoLink() {
  const { data: session } = useSession();
  const { data, refetch, isLoading } = useQuery<CosmoLinkStatus | null>({
    queryKey: COSMO_LINK_KEY,
    queryFn: async () => {
      const res = await fetch("/api/cosmo/status");
      if (res.status === 404 || res.status === 401) return null;
      if (!res.ok) return null;
      return res.json();
    },
    enabled: !!session,
  });

  const profileHref = !session
    ? "/sign-in"
    : !data
      ? "/link"
      : `/u/@${encodeURIComponent(data.nickname ?? data.address)}`;

  return {
    profileHref,
    isLinked: !!data,
    /** The linked account; null without one, undefined until that's known. */
    link: session ? data : undefined,
    isLoading,
    refetch,
  };
}
