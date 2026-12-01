"use client";

import { Popover as PopoverPrimitive } from "radix-ui";
import {
  type ComponentProps,
  type KeyboardEvent,
  type Ref,
  useCallback,
  useEffect,
  useId,
  useRef,
  useState,
} from "react";
import { Input } from "@/components/ui/input";
import {
  type CosmoSuggestion,
  MIN_SUGGEST_LENGTH,
  type ProgressSuggestResponse,
} from "@/lib/progress/suggest";
import { cn } from "@/lib/utils";

/** Long enough that a burst of typing settles into one request. */
const SUGGEST_DEBOUNCE_MS = 400;

function shortAddress(address: string) {
  return address.length > 12
    ? `${address.slice(0, 6)}…${address.slice(-4)}`
    : address;
}

type CosmoNicknameInputProps = Omit<
  ComponentProps<typeof Input>,
  "value" | "onChange" | "ref"
> & {
  value: string;
  onValueChange: (value: string) => void;
  /** Called when a suggestion is picked by click or Enter. */
  onPick: (suggestion: CosmoSuggestion) => void;
  inputRef?: Ref<HTMLInputElement>;
  /** A nickname that needs no suggestions — e.g. the profile already open. */
  suppressFor?: string;
  /** What Enter does to the highlighted row, shown in the key hints. */
  enterLabel?: string;
  /** Hold the list closed, e.g. while a submitted lookup is in flight. */
  suggestionsDisabled?: boolean;
  wrapperClassName?: string;
};

/**
 * A text input for a Cosmo nickname that, once typing pauses, drops down the
 * Cosmo accounts that match. Only typing queries — a value set by the parent
 * (a prefill, a restored nickname) or by picking a row never opens the list.
 */
export function CosmoNicknameInput({
  value,
  onValueChange,
  onPick,
  inputRef,
  suppressFor,
  enterLabel = "select",
  suggestionsDisabled = false,
  wrapperClassName,
  onKeyDown,
  onFocus,
  onBlur,
  readOnly,
  disabled,
  ...inputProps
}: CosmoNicknameInputProps) {
  const listId = useId();
  const [suggestions, setSuggestions] = useState<CosmoSuggestion[]>([]);
  const [open, setOpen] = useState(false);
  const [activeIndex, setActiveIndex] = useState(-1);
  // The last value the user typed. Anything else arriving in `value` came
  // from the parent or a pick, and shouldn't query.
  const typedRef = useRef<string | null>(null);
  const focusedRef = useRef(false);
  const anchorRef = useRef<HTMLDivElement>(null);

  const close = useCallback(() => {
    setOpen(false);
    setActiveIndex(-1);
  }, []);

  useEffect(() => {
    const trimmed = value.trim();
    if (
      readOnly ||
      disabled ||
      suggestionsDisabled ||
      typedRef.current !== value ||
      trimmed.length < MIN_SUGGEST_LENGTH ||
      (suppressFor && trimmed.toLowerCase() === suppressFor.toLowerCase())
    ) {
      setSuggestions([]);
      close();
      return;
    }

    const controller = new AbortController();
    const timer = setTimeout(async () => {
      try {
        const res = await fetch(
          `/api/progress/suggest?q=${encodeURIComponent(trimmed)}`,
          { signal: controller.signal },
        );
        if (!res.ok) return;
        const data: ProgressSuggestResponse = await res.json();
        const results = data.results ?? [];
        // Only ever replace the list wholesale, never blank it mid-flight —
        // an empty frame between two result sets reads as a flicker.
        setSuggestions(results);
        setActiveIndex(results.length > 0 ? 0 : -1);
        setOpen(focusedRef.current && results.length > 0);
      } catch {
        // Aborted or offline — leave whatever is on screen alone.
      }
    }, SUGGEST_DEBOUNCE_MS);

    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [value, readOnly, disabled, suggestionsDisabled, suppressFor, close]);

  function pick(suggestion: CosmoSuggestion) {
    typedRef.current = null;
    setSuggestions([]);
    close();
    onValueChange(suggestion.nickname);
    onPick(suggestion);
  }

  function handleKeyDown(e: KeyboardEvent<HTMLInputElement>) {
    if (open && suggestions.length > 0) {
      if (e.key === "ArrowDown") {
        e.preventDefault();
        setActiveIndex((i) => (i + 1) % suggestions.length);
        return;
      }
      if (e.key === "ArrowUp") {
        e.preventDefault();
        setActiveIndex((i) => (i <= 0 ? suggestions.length - 1 : i - 1));
        return;
      }
      if (e.key === "Escape") {
        // Don't let the Escape also close a dialog the input sits in.
        e.preventDefault();
        e.stopPropagation();
        close();
        return;
      }
      if (e.key === "Enter" && activeIndex >= 0) {
        e.preventDefault();
        pick(suggestions[activeIndex]);
        return;
      }
    }
    onKeyDown?.(e);
  }

  const showList = open && suggestions.length > 0;

  return (
    <PopoverPrimitive.Root
      open={showList}
      onOpenChange={(next) => {
        if (!next) close();
      }}
    >
      <PopoverPrimitive.Anchor
        ref={anchorRef}
        className={cn("relative", wrapperClassName)}
      >
        <Input
          {...inputProps}
          ref={inputRef}
          value={value}
          readOnly={readOnly}
          disabled={disabled}
          autoComplete="off"
          spellCheck={false}
          role="combobox"
          aria-autocomplete="list"
          aria-expanded={showList}
          aria-controls={listId}
          aria-activedescendant={
            showList && activeIndex >= 0
              ? `${listId}-option-${activeIndex}`
              : undefined
          }
          onChange={(e) => {
            typedRef.current = e.target.value;
            onValueChange(e.target.value);
          }}
          onKeyDown={handleKeyDown}
          onFocus={(e) => {
            focusedRef.current = true;
            if (suggestions.length > 0) setOpen(true);
            onFocus?.(e);
          }}
          onBlur={(e) => {
            focusedRef.current = false;
            close();
            onBlur?.(e);
          }}
        />
      </PopoverPrimitive.Anchor>
      {/* Portaled so no clipping parent or later sibling can cover it; Radix
          also layers it correctly when the input sits inside a dialog. */}
      <PopoverPrimitive.Portal>
        <PopoverPrimitive.Content
          side="bottom"
          align="start"
          sideOffset={8}
          collisionPadding={8}
          // Typing stays in the input; the list never takes focus.
          onOpenAutoFocus={(e) => e.preventDefault()}
          onCloseAutoFocus={(e) => e.preventDefault()}
          onInteractOutside={(e) => {
            if (anchorRef.current?.contains(e.target as Node)) {
              e.preventDefault();
            }
          }}
          className="z-[70] w-(--radix-popover-trigger-width) min-w-64 overflow-hidden rounded-xl border border-border bg-popover text-popover-foreground shadow-lg outline-hidden duration-150 data-[state=open]:animate-in data-[state=open]:fade-in-0 data-[side=bottom]:slide-in-from-top-1 data-[side=top]:slide-in-from-bottom-1"
        >
          <p className="px-4 pt-3 pb-1.5 text-xs font-medium text-muted-foreground">
            Results
          </p>
          <div id={listId} role="listbox" className="px-1.5 pb-1.5">
            {suggestions.map((suggestion, index) => {
              const active = index === activeIndex;
              return (
                <button
                  key={suggestion.address}
                  type="button"
                  id={`${listId}-option-${index}`}
                  role="option"
                  aria-selected={active}
                  tabIndex={-1}
                  // Keep focus in the input so its blur doesn't close the
                  // list (or fire the parent's blur handler) mid-click.
                  onMouseDown={(e) => e.preventDefault()}
                  onMouseEnter={() => setActiveIndex(index)}
                  onClick={() => pick(suggestion)}
                  className={cn(
                    "flex w-full items-center gap-3 rounded-lg px-2.5 py-2 text-left transition-colors",
                    active && "bg-accent",
                  )}
                >
                  <span
                    aria-hidden
                    className="grid size-8 shrink-0 place-items-center rounded-full bg-muted text-sm font-semibold uppercase text-muted-foreground"
                  >
                    {suggestion.nickname.charAt(0)}
                  </span>
                  <span
                    className={cn(
                      "min-w-0 truncate text-sm font-semibold",
                      active ? "text-primary" : "text-foreground",
                    )}
                  >
                    {suggestion.nickname}
                  </span>
                  <span className="shrink-0 font-mono text-xs text-muted-foreground">
                    {shortAddress(suggestion.address)}
                  </span>
                </button>
              );
            })}
          </div>
          <div className="hidden items-center justify-between gap-4 border-t border-border px-4 py-2 text-xs text-muted-foreground md:flex">
            <span className="flex items-center gap-1.5">
              <Kbd>↑</Kbd>
              <Kbd>↓</Kbd>
              to move
              <Kbd className="ml-2">↵</Kbd>
              {enterLabel}
            </span>
            <span className="flex items-center gap-1.5">
              <Kbd>esc</Kbd>
              close
            </span>
          </div>
        </PopoverPrimitive.Content>
      </PopoverPrimitive.Portal>
    </PopoverPrimitive.Root>
  );
}

function Kbd({
  className,
  children,
}: {
  className?: string;
  children: React.ReactNode;
}) {
  return (
    <kbd
      className={cn(
        "inline-flex h-5 min-w-5 items-center justify-center rounded bg-muted px-1 font-sans text-[11px] font-medium text-muted-foreground",
        className,
      )}
    >
      {children}
    </kbd>
  );
}
