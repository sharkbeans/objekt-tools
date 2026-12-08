"use client";

import { LockIcon } from "lucide-react";
import {
  DetailPill,
  ObjektFlipCard,
} from "@/components/objekt/objekt-detail-parts";
import { rareSerialShimmerClass } from "@/components/objekt/objekt-images";
import { Badge } from "@/components/ui/badge";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { artistLabel } from "@/lib/artist-utils";
import { formatOwnedSerial, type OwnedObjekt } from "@/lib/owned-objekt-params";
import { cn } from "@/lib/utils";

interface CardProps {
  objekt: OwnedObjekt;
  priority?: boolean;
  onOpen: (objekt: OwnedObjekt) => void;
}

export function OwnedObjektCard({
  objekt,
  priority = false,
  onOpen,
}: CardProps) {
  const serialLabel = formatOwnedSerial(objekt.serial, objekt.serialEstimated);
  // The low-serial shimmer claims a real #1-9; an estimate can't make that.
  const shimmer = objekt.serialEstimated
    ? ""
    : rareSerialShimmerClass(objekt.serial);

  return (
    <button
      type="button"
      onClick={() => onOpen(objekt)}
      className="flex w-full flex-col gap-1 text-left"
      aria-label={`${objekt.collectionId} ${serialLabel}${objekt.transferable ? "" : ", not transferable"}`}
    >
      <div className="relative aspect-[11/17] w-full overflow-hidden rounded">
        {/* biome-ignore lint/performance/noImgElement: Indexer image URLs are already optimized card assets. */}
        <img
          src={objekt.thumbnailImage}
          alt=""
          loading={priority ? "eager" : "lazy"}
          fetchPriority={priority ? "high" : "auto"}
          className="h-full w-full object-cover"
        />
        <span
          className={cn(
            "absolute top-1 left-1 rounded bg-black/60 px-1 font-mono text-[9px] text-white",
            shimmer,
          )}
          title={
            objekt.serialEstimated
              ? "Estimated serial: COSMO's real serial isn't known yet"
              : undefined
          }
        >
          {serialLabel}
        </span>
        {!objekt.transferable && (
          <span
            className="absolute top-1 right-1 flex h-5 w-5 items-center justify-center rounded-full bg-black/70 text-white"
            title="Not transferable"
          >
            <LockIcon className="h-3 w-3" aria-hidden="true" />
          </span>
        )}
      </div>
      <p className="truncate text-center text-[11px] leading-tight">
        <span className="font-medium">{objekt.member}</span>{" "}
        <span className="text-muted-foreground">{objekt.collectionNo}</span>
      </p>
    </button>
  );
}

interface DialogProps {
  objekt: OwnedObjekt | null;
  onOpenChange: (open: boolean) => void;
}

export function OwnedObjektDialog({ objekt, onOpenChange }: DialogProps) {
  const o = objekt;
  const title = o
    ? [o.season, o.member, o.collectionNo].filter(Boolean).join(" ")
    : "";

  return (
    <Dialog open={o !== null} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90vh] gap-0 overflow-y-auto p-0 sm:max-w-3xl!">
        {o && (
          <div className="flex flex-col sm:flex-row">
            <div className="flex w-full shrink-0 items-center justify-center bg-background p-5 sm:w-90">
              <ObjektFlipCard
                // A new objekt starts face up.
                key={o.objektId}
                frontImage={o.frontImage || o.thumbnailImage}
                backImage={o.backImage}
                accentColor={o.accentColor}
                alt={title}
              />
            </div>

            <div className="flex-1 space-y-4 p-5">
              <DialogHeader className="space-y-1">
                <p className="text-xs text-muted-foreground">
                  {o.collectionId}
                </p>
                <DialogTitle className="text-lg">{title}</DialogTitle>
                <DialogDescription className="sr-only">
                  Details for {title}
                </DialogDescription>
              </DialogHeader>

              <div className="flex flex-wrap gap-1.5">
                <DetailPill label="Artist" value={artistLabel(o.artist)} />
                <DetailPill label="Member" value={o.member} />
                <DetailPill label="Season" value={o.season} />
                <DetailPill label="Class" value={o.class} />
                <DetailPill
                  label="Type"
                  value={o.onOffline === "online" ? "Digital" : "Physical"}
                />
              </div>

              <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-2 text-sm">
                <dt className="text-muted-foreground">Serial</dt>
                <dd className="font-medium tabular-nums">
                  {formatOwnedSerial(o.serial, o.serialEstimated)}
                  {o.serialEstimated && (
                    <span className="block text-xs font-normal text-muted-foreground">
                      {o.serial > 0
                        ? "Estimated. COSMO's real serial for this objekt isn't known yet."
                        : "COSMO's serial for this objekt isn't known."}
                    </span>
                  )}
                </dd>

                <dt className="text-muted-foreground">Transferable</dt>
                <dd>
                  <Badge
                    variant={o.transferable ? "secondary" : "outline"}
                    className="rounded px-1.5 py-0.5 text-xs font-normal"
                  >
                    {o.transferable ? "Yes" : "No"}
                  </Badge>
                </dd>

                <dt className="text-muted-foreground">Token ID</dt>
                <dd className="break-all font-mono text-xs leading-5 text-muted-foreground">
                  {o.objektId}
                </dd>
              </dl>
            </div>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
