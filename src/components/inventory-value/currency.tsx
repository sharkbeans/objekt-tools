"use client";

import { ChevronDownIcon } from "lucide-react";
import {
  createContext,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { cn } from "@/lib/utils";
import {
  asCurrency,
  CURRENCIES,
  type CurrencyCode,
  guessCurrency,
  type Money,
  money,
  type UsdRates,
} from "./money";

const STORAGE_KEY = "inventory-value-currency";

const CurrencyContext = createContext<
  Money & { choose: (code: CurrencyCode) => void }
>({ ...money("USD", null), choose: () => {} });

export const useMoney = () => useContext(CurrencyContext);

export function CurrencyProvider({
  initial,
  children,
}: {
  /** From ?currency=, which wins over the saved choice. */
  initial: CurrencyCode | null;
  children: React.ReactNode;
}) {
  const [chosen, setChosen] = useState<CurrencyCode>(initial ?? "USD");
  const [rates, setRates] = useState<UsdRates | null>(null);

  useEffect(() => {
    if (initial) return;
    const saved = asCurrency(localStorage.getItem(STORAGE_KEY));
    const guess = saved ?? guessCurrency();
    if (guess) setChosen(guess);
  }, [initial]);

  useEffect(() => {
    let live = true;
    // Without rates everything stays in USD, so a failure needs no message.
    fetch("/api/inventory-value/rates")
      .then((response) => (response.ok ? response.json() : null))
      .then((body) => live && body && setRates(body as UsdRates))
      .catch(() => {});
    return () => {
      live = false;
    };
  }, []);

  const value = useMemo(
    () => ({
      ...money(chosen, rates),
      choose: (code: CurrencyCode) => {
        setChosen(code);
        localStorage.setItem(STORAGE_KEY, code);
      },
    }),
    [chosen, rates],
  );
  return (
    <CurrencyContext.Provider value={value}>
      {children}
    </CurrencyContext.Provider>
  );
}

export function CurrencySelect() {
  const { code, choose } = useMoney();
  return (
    <select
      aria-label="Currency"
      value={code}
      onChange={(e) => choose(e.target.value as CurrencyCode)}
      className="h-9 rounded-md border border-border bg-background px-2 text-sm font-medium"
    >
      {CURRENCIES.map((c) => (
        <option key={c} value={c}>
          {c}
        </option>
      ))}
    </select>
  );
}

/**
 * The currency as a quiet menu beside a figure ("6,000 MYR ⌄"): the code
 * is the trigger. Sized by the caller's text classes.
 */
export function CurrencyMenu({ className }: { className?: string }) {
  const { code, choose } = useMoney();
  // Picked by tap or click: don't hand focus back to the trigger, where it
  // would draw a focus ring. By keyboard it goes back as usual.
  const byPointer = useRef(false);
  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        aria-label={`Currency: ${code}`}
        className={cn(
          "inline-flex items-center gap-0.5 rounded-md text-muted-foreground outline-none transition-colors hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring data-[state=open]:text-foreground",
          className,
        )}
      >
        {code}
        <ChevronDownIcon className="size-[0.8em]" />
      </DropdownMenuTrigger>
      <DropdownMenuContent
        align="start"
        className="max-h-72 min-w-24"
        onPointerDown={() => {
          byPointer.current = true;
        }}
        onKeyDown={() => {
          byPointer.current = false;
        }}
        onCloseAutoFocus={(event) => {
          if (byPointer.current) event.preventDefault();
          byPointer.current = false;
        }}
      >
        <DropdownMenuRadioGroup
          value={code}
          onValueChange={(value) => choose(value as CurrencyCode)}
        >
          {CURRENCIES.map((c) => (
            <DropdownMenuRadioItem key={c} value={c}>
              {c}
            </DropdownMenuRadioItem>
          ))}
        </DropdownMenuRadioGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
