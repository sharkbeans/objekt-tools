"use client";

import { useQueryClient } from "@tanstack/react-query";
import { EyeOffIcon } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { toast } from "sonner";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import {
  COSMO_LINK_KEY,
  type CosmoLinkStatus,
  useCosmoLink,
} from "@/hooks/use-cosmo-link";
import { useSession } from "@/lib/auth-client";
import { sectionHref } from "@/lib/sections";

const valuePath = (nickname: string) =>
  sectionHref(`/collection/${encodeURIComponent(nickname)}?view=value`, {
    currentSection: "collect",
  });

export const quietLink =
  "text-xs text-muted-foreground underline-offset-2 hover:text-foreground hover:underline";

/**
 * Hiding a collection's value from everyone else. Its owner gets the switch,
 * someone who may be them a way to link their Cosmo account (signing in on
 * the way), and anyone linked to another account nothing.
 */
export function ValuePrivacy({
  nickname,
  address,
}: {
  nickname: string;
  address: string;
}) {
  const { data: session, isPending } = useSession();
  const { link } = useCosmoLink();
  const queryClient = useQueryClient();
  const [saving, setSaving] = useState(false);

  // Not known yet: showing the wrong one first would flicker.
  if (isPending || (session && link === undefined)) return null;

  if (!session || !link) {
    const params = new URLSearchParams({
      nickname,
      returnTo: valuePath(nickname),
    });
    return (
      <Link href={`/link?${params}`} className={quietLink}>
        Yours? Hide it
      </Link>
    );
  }
  if (link.address.toLowerCase() !== address.toLowerCase()) return null;

  const show = (hideValue: boolean) =>
    queryClient.setQueryData<CosmoLinkStatus | null>(
      COSMO_LINK_KEY,
      (old) => old && { ...old, hideValue },
    );
  const change = async (hidden: boolean) => {
    setSaving(true);
    show(hidden);
    try {
      const response = await fetch("/api/inventory-value/privacy", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ hidden }),
      });
      if (!response.ok) throw new Error(response.statusText);
    } catch {
      show(!hidden);
      toast.error("Couldn't save that. Try again.");
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="flex items-center gap-2">
      <Switch
        id="hide-value"
        checked={link.hideValue}
        disabled={saving}
        onCheckedChange={(hidden) => void change(hidden)}
      />
      <Label htmlFor="hide-value" className="text-xs font-normal">
        Hide from others
      </Label>
    </div>
  );
}

/** In place of a value its owner hid. */
export function HiddenValue({ nickname }: { nickname: string }) {
  const { data: session, isPending } = useSession();
  return (
    <div className="flex flex-col items-center gap-2 py-16 text-muted-foreground">
      <EyeOffIcon aria-hidden className="size-6" />
      <p className="text-sm">Value hidden</p>
      {!isPending && !session && (
        <Link
          href={`/sign-in?${new URLSearchParams({ returnTo: valuePath(nickname) })}`}
          className={quietLink}
        >
          Yours? Sign in
        </Link>
      )}
    </div>
  );
}
