"use client";

import { useEffect, useState } from "react";

/**
 * How old the numbers are: the server keeps a valued wallet for a few
 * minutes, so a reload can show a cached result. Refresh values it again.
 */
export function ValuedAt({
  at,
  refreshing,
  onRefresh,
}: {
  at: string;
  refreshing: boolean;
  onRefresh: () => void;
}) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 30_000);
    return () => clearInterval(timer);
  }, []);
  const minutes = Math.floor((now - new Date(at).getTime()) / 60_000);
  return (
    <p className="flex items-center justify-end gap-2 text-xs text-muted-foreground">
      {refreshing
        ? "Refreshing…"
        : minutes < 1
          ? "Valued just now"
          : `Valued ${minutes} min ago`}
      <button
        type="button"
        onClick={onRefresh}
        disabled={refreshing}
        className="underline-offset-2 hover:text-foreground hover:underline disabled:opacity-50"
      >
        Refresh
      </button>
    </p>
  );
}
