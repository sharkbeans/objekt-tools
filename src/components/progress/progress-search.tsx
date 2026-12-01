"use client";

import { SearchIcon } from "lucide-react";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import { CosmoNicknameInput } from "@/components/cosmo/cosmo-nickname-input";
import { Label } from "@/components/ui/label";
import {
  readStoredCosmoUsername,
  storeCosmoUsername,
} from "@/lib/cosmo-username-storage";
import type { ProgressIdentityResponse } from "@/lib/progress/types";
import { sectionForHostname, sectionHref } from "@/lib/sections";
import { cn } from "@/lib/utils";

export type ProgressNavigationState = {
  nickname: string;
  phase: "resolving" | "opening";
} | null;

export const PROGRESS_NAVIGATION_EVENT = "progress-user-navigation";

export function ProgressSearch({
  defaultNickname,
  showLabel = true,
  placeholder = "Cosmo nickname",
  buttonLabel = "Search",
  buildHref,
  onNavigationChange,
}: {
  defaultNickname?: string;
  showLabel?: boolean;
  placeholder?: string;
  buttonLabel?: string;
  buildHref?: (nickname: string, data: ProgressIdentityResponse) => string;
  onNavigationChange?: (state: ProgressNavigationState) => void;
}) {
  const router = useRouter();
  const [value, setValue] = useState(defaultNickname ?? "");
  const [error, setError] = useState<string | null>(null);
  const [checking, setChecking] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);

  const publishNavigation = useCallback(
    (state: ProgressNavigationState) => {
      onNavigationChange?.(state);
      window.dispatchEvent(
        new CustomEvent<ProgressNavigationState>(PROGRESS_NAVIGATION_EVENT, {
          detail: state,
        }),
      );
    },
    [onNavigationChange],
  );

  useEffect(() => {
    if (!error) return;
    const el = inputRef.current;
    if (!el) return;
    el.classList.remove("is-shaking");
    void el.offsetWidth; // force reflow so the animation replays
    el.classList.add("is-shaking");
  }, [error]);

  useEffect(() => {
    if (typeof window === "undefined") return;
    if (defaultNickname) return;
    const saved = readStoredCosmoUsername();
    if (saved) setValue(saved);
  }, [defaultNickname]);

  const openIdentity = useCallback(
    (data: ProgressIdentityResponse) => {
      storeCosmoUsername(data.nickname, data.address);
      // Read the host here, on click, not during render: this search sits on
      // both the root home page and the collect host, and a link built for
      // the wrong one sends a nickname to its root-domain profile.
      const host = sectionForHostname(window.location.hostname);
      const href = buildHref
        ? buildHref(data.nickname, data)
        : sectionHref(
            `/collection/${encodeURIComponent(data.nickname)}`,
            host && host !== "root" ? { currentSection: host } : undefined,
          );
      const target = new URL(href, window.location.href);
      const current = new URL(window.location.href);
      if (
        target.origin === current.origin &&
        target.pathname === current.pathname &&
        target.search === current.search
      ) {
        setValue(data.nickname);
        return false;
      }

      publishNavigation({ nickname: data.nickname, phase: "opening" });
      router.push(href);
      return true;
    },
    [buildHref, router, publishNavigation],
  );

  function selectSuggestion(suggestion: ProgressIdentityResponse) {
    if (checking) return;
    setError(null);
    setChecking(true);
    publishNavigation({ nickname: suggestion.nickname, phase: "resolving" });
    // The suggestion already carries the resolved address, so this skips the
    // /resolve round trip the typed path needs.
    if (!openIdentity(suggestion)) {
      setChecking(false);
      publishNavigation(null);
    }
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    const trimmed = value.trim();
    if (!trimmed || checking) return;
    if (
      defaultNickname &&
      trimmed.toLowerCase() === defaultNickname.toLowerCase()
    ) {
      setValue(defaultNickname);
      return;
    }
    let navigationStarted = false;
    setError(null);
    setChecking(true);
    publishNavigation({ nickname: trimmed, phase: "resolving" });
    try {
      const res = await fetch(
        `/api/progress/resolve/${encodeURIComponent(trimmed)}`,
      );
      if (!res.ok) {
        const body = await res.json().catch(() => ({}));
        setError(
          res.status === 404
            ? "Cosmo user not found."
            : (body.error ?? "Failed to look up user. Try again."),
        );
        return;
      }
      const data: ProgressIdentityResponse = await res.json();
      navigationStarted = openIdentity(data);
    } catch {
      setError("Failed to look up user. Try again.");
    } finally {
      if (!navigationStarted) {
        setChecking(false);
        publishNavigation(null);
      }
    }
  }

  return (
    <form onSubmit={handleSubmit} className="space-y-2">
      {/* Always labelled; hidden visually when the caller has its own heading. */}
      <Label
        htmlFor="progress-search-nickname"
        className={showLabel ? "text-sm font-medium" : "sr-only"}
      >
        Cosmo Username
      </Label>
      <div className={cn("t-input-wrap", error && "is-error")}>
        <div className="flex flex-col gap-2 sm:flex-row">
          <CosmoNicknameInput
            inputRef={inputRef}
            id="progress-search-nickname"
            type="text"
            value={value}
            onValueChange={(next) => {
              setValue(next);
              if (error) setError(null);
            }}
            onPick={selectSuggestion}
            suppressFor={defaultNickname}
            enterLabel="open"
            suggestionsDisabled={checking}
            aria-invalid={!!error}
            placeholder={placeholder}
            maxLength={30}
            wrapperClassName="flex-1"
            className={cn(
              "t-input h-12 w-full bg-background text-base md:text-base",
              error && "is-error",
            )}
          />
          <button
            type="submit"
            disabled={checking}
            className="flex h-12 items-center justify-center gap-1.5 rounded-md bg-primary px-6 text-sm font-medium text-primary-foreground hover:bg-primary/90 transition-colors disabled:opacity-60"
          >
            {checking ? (
              "Searching..."
            ) : (
              <>
                <SearchIcon className="h-4 w-4" />
                {buttonLabel}
              </>
            )}
          </button>
        </div>
        <p className="t-error-msg mt-2 text-sm text-destructive">{error}</p>
      </div>
    </form>
  );
}
