"use client";

import { useState } from "react";
import { TiltCard } from "@/components/tilt-card";
import { Badge } from "@/components/ui/badge";

// Pieces shared by the objekt detail dialogs (collection dex and owned list).

export function DetailPill({ label, value }: { label: string; value: string }) {
  return (
    <Badge variant="secondary" className="gap-1.5 rounded-md px-2 py-1">
      <span className="text-muted-foreground">{label}</span>
      <span className="font-semibold text-foreground">{value}</span>
    </Badge>
  );
}

interface ObjektFlipCardProps {
  frontImage: string;
  /** Empty for collections first seen on Base: the card then doesn't flip. */
  backImage: string;
  accentColor?: string | null;
  alt: string;
}

/** A tilting objekt card that flips to its back on click, when it has one. */
export function ObjektFlipCard({
  frontImage,
  backImage,
  accentColor,
  alt,
}: ObjektFlipCardProps) {
  const [flipped, setFlipped] = useState(false);
  const [backLoaded, setBackLoaded] = useState(false);
  const hasBack = backImage.length > 0;

  return (
    <div className="flex w-full flex-col items-center gap-2">
      <TiltCard
        className="aspect-11/17 w-full max-w-56 select-none rounded perspective-distant sm:max-w-none"
        onClick={hasBack ? () => setFlipped((prev) => !prev) : undefined}
      >
        <div
          className="relative size-full transition-transform duration-300 [transform-style:preserve-3d]"
          style={{ transform: flipped ? "rotateY(180deg)" : undefined }}
        >
          {/* Front */}
          <div className="absolute inset-0 overflow-hidden rounded [backface-visibility:hidden]">
            {/* biome-ignore lint/performance/noImgElement: Indexer image URLs are already optimized card assets. */}
            <img
              src={frontImage}
              alt={alt}
              className="h-full w-full object-cover"
            />
          </div>

          {/* Back */}
          {hasBack && (
            <div
              className="absolute inset-0 overflow-hidden rounded [backface-visibility:hidden]"
              style={{ transform: "rotateY(180deg)" }}
            >
              {/* biome-ignore lint/performance/noImgElement: Indexer image URLs are already optimized card assets. */}
              <img
                src={backImage}
                alt={`${alt} (back)`}
                loading="lazy"
                className="h-full w-full object-cover"
                onLoad={() => setBackLoaded(true)}
              />
              {!backLoaded && (
                <div
                  className="absolute inset-0 bg-black"
                  style={
                    accentColor ? { backgroundColor: accentColor } : undefined
                  }
                />
              )}
            </div>
          )}
        </div>
      </TiltCard>
      {!hasBack && (
        <p className="text-xs text-muted-foreground">No back image yet</p>
      )}
    </div>
  );
}
