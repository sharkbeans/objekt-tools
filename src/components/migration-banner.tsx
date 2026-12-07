"use client";

import { XIcon } from "lucide-react";
import { useEffect, useState } from "react";

// Temporary: COSMO moved objekts from Abstract to Base on 2026-12-07 and gave
// every user a new wallet. The shared indexer only reads Abstract, so
// collections show up empty until it indexes Base. Remove this banner then.
const DISMISS_KEY = "base-migration-banner-dismissed";

export function MigrationBanner() {
  const [dismissed, setDismissed] = useState(true); // start hidden to avoid flash

  useEffect(() => {
    setDismissed(sessionStorage.getItem(DISMISS_KEY) === "1");
  }, []);

  if (dismissed) return null;

  function handleDismiss() {
    sessionStorage.setItem(DISMISS_KEY, "1");
    setDismissed(true);
  }

  return (
    <div className="border-b border-amber-500/40 bg-amber-500/10 px-4 py-2.5">
      <div className="container mx-auto flex items-center justify-between gap-4">
        <p className="text-sm text-center flex-1">
          <span className="font-medium text-amber-400">
            COSMO is moving objekts to a new blockchain (Base)
          </span>
          <span className="text-muted-foreground">
            . Collections may show up empty or incomplete until our data source
            catches up. Your objekts are safe.
          </span>
        </p>
        <button
          type="button"
          onClick={handleDismiss}
          className="shrink-0 text-muted-foreground hover:text-foreground transition-colors"
          aria-label="Dismiss"
        >
          <XIcon className="h-4 w-4" />
        </button>
      </div>
    </div>
  );
}
