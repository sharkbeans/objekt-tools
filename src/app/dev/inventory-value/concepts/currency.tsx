"use client";

import { createContext, useContext, useEffect, useMemo, useState } from "react";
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
    fetch("/api/dev/inventory-value/rates")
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
