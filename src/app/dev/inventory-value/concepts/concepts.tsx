"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import type { InventoryValueResponse } from "@/lib/dev/inventory-value";
import { cn } from "@/lib/utils";
import { Binder } from "./binder";
import { derive } from "./derive";
import { Portfolio } from "./portfolio";
import { ShareCard } from "./share-card";

export type ConceptId = "portfolio" | "binder" | "share";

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
  const d = useMemo(() => (data ? derive(data) : null), [data]);

  const load = useCallback(async (name: string) => {
    if (!name) return;
    setLoading(true);
    setError(null);
    try {
      const response = await fetch(
        `/api/dev/inventory-value?nickname=${encodeURIComponent(name)}`,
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
    window.history.replaceState(null, "", `?${params}`);
  }, [data?.nickname, concept]);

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
      {loading && !data && (
        <p className="py-16 text-center text-sm text-muted-foreground">
          Valuing wallet…
        </p>
      )}
      {data && d && (
        <>
          {concept === "portfolio" && <Portfolio data={data} d={d} />}
          {concept === "binder" && <Binder data={data} d={d} />}
          {concept === "share" && <ShareCard data={data} d={d} />}
        </>
      )}
    </div>
  );
}
