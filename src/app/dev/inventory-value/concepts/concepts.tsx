"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useState } from "react";
import { Binder } from "@/components/inventory-value/binder";
import { CollectionDialogProvider } from "@/components/inventory-value/collection-dialog";
import {
  CurrencyProvider,
  CurrencySelect,
  useMoney,
} from "@/components/inventory-value/currency";
import { derive } from "@/components/inventory-value/derive";
import type { CurrencyCode } from "@/components/inventory-value/money";
import { Portfolio } from "@/components/inventory-value/portfolio";
import {
  type ConceptId,
  ConceptSkeleton,
  Reveal,
} from "@/components/inventory-value/skeleton";
import { ValuedAt } from "@/components/inventory-value/valued-at";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import type { InventoryValueResponse } from "@/lib/inventory-value";
import { cn } from "@/lib/utils";
import { ShareCard } from "./share-card";

export type { ConceptId };

const CONCEPTS: { id: ConceptId; label: string; blurb: string }[] = [
  {
    id: "portfolio",
    label: "A · Portfolio",
    blurb: "Headline value, how sure it is, how it moved, what drives it.",
  },
  {
    id: "binder",
    label: "B · Binder",
    blurb: "The collection grid with a price on each card and group subtotals.",
  },
  {
    id: "share",
    label: "C · Share card",
    blurb: "One image to post, like Steam inventory value screenshots.",
  },
];

export function Concepts({
  initialCurrency,
  ...props
}: {
  initialNickname: string;
  initialConcept: ConceptId;
  initialCurrency: CurrencyCode | null;
}) {
  return (
    <CurrencyProvider initial={initialCurrency}>
      <ConceptsPage {...props} />
    </CurrencyProvider>
  );
}

function ConceptsPage({
  initialNickname,
  initialConcept,
}: {
  initialNickname: string;
  initialConcept: ConceptId;
}) {
  const [nickname, setNickname] = useState(initialNickname);
  const [concept, setConcept] = useState<ConceptId>(initialConcept);
  const [data, setData] = useState<InventoryValueResponse | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const { code } = useMoney();
  const d = useMemo(() => (data ? derive(data) : null), [data]);

  const [loadingName, setLoadingName] = useState(initialNickname);
  const load = useCallback(async (name: string, fresh = false) => {
    if (!name) return;
    setLoading(true);
    setLoadingName(name);
    setError(null);
    // Another wallet: show the skeleton, not the last wallet's numbers.
    setData((prev) =>
      prev && prev.nickname.toLowerCase() === name.toLowerCase() ? prev : null,
    );
    try {
      const response = await fetch(
        `/api/inventory-value?nickname=${encodeURIComponent(name)}${fresh ? "&fresh=1" : ""}`,
      );
      const body = await response.json();
      if (!response.ok) throw new Error(body.error ?? response.statusText);
      setData(body as InventoryValueResponse);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
      setData(null);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (initialNickname) void load(initialNickname);
  }, [initialNickname, load]);

  // Keep the URL shareable: ?nick=…&v=…
  useEffect(() => {
    const params = new URLSearchParams();
    if (data?.nickname) params.set("nick", data.nickname);
    params.set("v", concept);
    // So a shared link and its preview image keep the currency.
    if (code !== "USD") params.set("currency", code);
    window.history.replaceState(null, "", `?${params}`);
  }, [data?.nickname, concept, code]);

  return (
    <div className="mx-auto w-full max-w-7xl space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div className="space-y-1">
          <p className="text-sm font-medium text-muted-foreground">
            Dev ·{" "}
            <Link href="/dev/inventory-value" className="underline">
              debug table
            </Link>
          </p>
          <h1 className="text-[1.75rem] leading-tight font-extrabold tracking-[-0.03em]">
            Inventory value concepts
          </h1>
        </div>
        <form
          className="flex gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            void load(nickname.trim());
          }}
        >
          <Input
            value={nickname}
            onChange={(e) => setNickname(e.target.value)}
            placeholder="Cosmo nickname"
            className="w-56"
          />
          <CurrencySelect />
          <Button type="submit" disabled={loading}>
            {loading ? "Valuing…" : "Value"}
          </Button>
        </form>
      </div>

      <nav className="grid gap-2 sm:grid-cols-3">
        {CONCEPTS.map((c) => (
          <button
            key={c.id}
            type="button"
            onClick={() => setConcept(c.id)}
            className={cn(
              "rounded-lg border p-3 text-left transition-colors",
              c.id === concept
                ? "border-foreground bg-card"
                : "border-border text-muted-foreground hover:text-foreground",
            )}
          >
            <p className="font-semibold">{c.label}</p>
            <p className="text-xs text-muted-foreground">{c.blurb}</p>
          </button>
        ))}
      </nav>

      {error && <p className="text-sm text-destructive">{error}</p>}
      {(data || loading) && (
        <Reveal
          ready={!!(data && d)}
          skeleton={
            <ConceptSkeleton concept={concept} nickname={loadingName} />
          }
        >
          {data && d && (
            <div className="space-y-3">
              <ValuedAt
                at={data.valuedAt}
                refreshing={loading}
                onRefresh={() => void load(data.nickname, true)}
              />
              <CollectionDialogProvider nickname={data.nickname}>
                {concept === "portfolio" && <Portfolio data={data} d={d} />}
                {concept === "binder" && <Binder data={data} d={d} />}
                {concept === "share" && <ShareCard data={data} d={d} />}
              </CollectionDialogProvider>
            </div>
          )}
        </Reveal>
      )}
    </div>
  );
}
