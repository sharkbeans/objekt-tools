import type { ReactNode } from "react";
import sharp from "sharp";
import { FEW, OTHER, SOLID, THIN } from "@/components/inventory-value/derive";
import { valueWallet } from "@/lib/inventory-value";
import { getMemberColor } from "@/lib/member-colors";
import { getMemberImages } from "@/lib/progress/member-images.server";
import { loadOverviewRollups } from "@/lib/progress/overview-rollups";
import { topMember } from "@/lib/progress/top-member";
import { LogoMark, SHARE_CARD_PAL as PAL } from "@/lib/share-card";
import { canSeeValue } from "@/lib/value-privacy.server";

// A collector's link previews: what their collection is worth, their most
// collected member, or the two side by side.

export type EmbedCard = "both" | "value" | "progress";

// A preview that takes too long is dropped by whoever asked for it, so past
// this it's drawn without the value. Valuing goes on, for the next one.
const VALUE_TIMEOUT_MS = 6000;

export type EmbedValue = {
  totalUsd: number;
  parts: { label: string; usd: number; color: string }[];
  top: { image: string | null; price: string }[];
};

export type EmbedProgress = {
  member: string;
  owned: number;
  total: number;
  color: string;
  image: string | null;
};

/**
 * An image as a PNG data URI. Satori can't read webp, which some thumbnails
 * are. Null when it can't be had, so one bad image doesn't break the card.
 */
async function loadImage(
  url: string,
  width: number,
  height: number,
): Promise<string | null> {
  try {
    const res = await fetch(url, { signal: AbortSignal.timeout(3000) });
    if (!res.ok) return null;
    const png = await sharp(Buffer.from(await res.arrayBuffer()))
      .resize(width, height, { fit: "cover", position: "top" })
      .png()
      .toBuffer();
    return `data:image/png;base64,${png.toString("base64")}`;
  } catch {
    return null;
  }
}

const OBJEKT = { width: 180, height: 279 };
const PORTRAIT = 320;
const TOP_OBJEKTS = 4;

const usd = (n: number) => `$${Math.round(n).toLocaleString("en-US")}`;
const shortUsd = (n: number) =>
  n < 1000
    ? usd(n)
    : `$${new Intl.NumberFormat("en-US", { notation: "compact", maximumFractionDigits: 1 }).format(n)}`;
const unitUsd = (n: number) => (n < 10 ? `$${n.toFixed(2)}` : shortUsd(n));

/**
 * What the wallet is worth, or null if that's hidden or can't be had in
 * time. A preview is public wherever it's posted, so a hidden value stays
 * hidden even when its owner is the one asking.
 */
export async function loadEmbedValue(
  nickname: string,
  address: string,
): Promise<EmbedValue | null> {
  if (!(await canSeeValue(address, null))) return null;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<null>((resolve) => {
    timer = setTimeout(() => resolve(null), VALUE_TIMEOUT_MS);
  });
  try {
    const valued = valueWallet(nickname, address);
    const data = await Promise.race([valued, timeout]);
    if (!data) {
      // Nobody is waiting for it any more, so nobody else would catch it.
      valued.catch(() => {});
      return null;
    }
    const { byTier, valueUsd } = data.totals;
    const top = data.collections
      .filter((c) => c.priceUsd !== null)
      .sort((a, b) => (b.priceUsd ?? 0) - (a.priceUsd ?? 0))
      .slice(0, TOP_OBJEKTS);
    return {
      totalUsd: valueUsd,
      parts: [
        { label: "high", usd: byTier.liquid.valueUsd, color: SOLID },
        { label: "med", usd: byTier.thin.valueUsd, color: THIN },
        {
          label: "low",
          usd:
            byTier.few.valueUsd +
            byTier.unpriced.valueUsd +
            byTier.unlisted.valueUsd,
          color: FEW,
        },
      ],
      top: await Promise.all(
        top.map(async (c) => ({
          image: await loadImage(
            c.thumbnailImage ?? c.frontImage,
            OBJEKT.width,
            OBJEKT.height,
          ),
          price: `${c.estimated ? "~" : ""}${unitUsd(c.priceUsd ?? 0)}`,
        })),
      ),
    };
  } finally {
    clearTimeout(timer);
  }
}

/** The collector's most collected member, or null if they've started none. */
export async function loadEmbedProgress(
  address: string,
): Promise<EmbedProgress | null> {
  const top = topMember(await loadOverviewRollups(address));
  if (!top) return null;
  const images = await getMemberImages().catch(
    (): Record<string, string> => ({}),
  );
  const url = images[`${top.artist}|${top.member}`];
  return {
    member: top.member,
    owned: top.owned,
    total: top.total,
    color: getMemberColor(top.artist, top.member) ?? PAL.fg,
    image: url ? await loadImage(url, PORTRAIT, PORTRAIT) : null,
  };
}

// As the Grids tab shows it: never 100% until it is.
function percentLabel(owned: number, total: number): string {
  if (owned >= total) return "100%";
  const percent = Math.min(99.9, (owned / total) * 100);
  return `${Number(percent.toFixed(1))}%`;
}

const CANVAS_PADDING = 44;
const PANEL_PADDING = 36;
const GAP = 24;
const FULL_WIDTH = 1200 - 2 * CANVAS_PADDING;
const HALF_WIDTH = (FULL_WIDTH - GAP) / 2;

/** The largest size, up to `max`, that fits `text` in `width`. */
const fontSizeFor = (text: string, width: number, max: number) =>
  Math.min(max, Math.floor(width / (text.length * 0.6)));

/** A headline number over a bar, with the art beside it when there's room. */
function Panel({
  wide,
  label,
  headline,
  segments,
  under,
  art,
}: {
  wide: boolean;
  label: string;
  headline: string;
  segments: { share: number; color: string }[];
  under: ReactNode;
  art: ReactNode;
}) {
  const inner = (wide ? FULL_WIDTH : HALF_WIDTH) - 2 * PANEL_PADDING;
  const textWidth = wide ? 490 : inner;
  return (
    <div
      style={{
        display: "flex",
        flexDirection: wide ? "row" : "column",
        justifyContent: "space-between",
        alignItems: wide ? "center" : "stretch",
        width: wide ? FULL_WIDTH : HALF_WIDTH,
        height: "100%",
        padding: PANEL_PADDING,
        borderRadius: 20,
        border: `1px solid ${PAL.border}`,
        background: PAL.surface,
      }}
    >
      <div
        style={{ display: "flex", flexDirection: "column", width: textWidth }}
      >
        <div
          style={{
            display: "flex",
            fontFamily: "Member",
            fontSize: wide ? 44 : 30,
            color: wide ? PAL.soft : PAL.muted,
          }}
        >
          {label}
        </div>
        <div
          style={{
            display: "flex",
            marginTop: 4,
            fontFamily: "Member",
            fontSize: fontSizeFor(headline, textWidth, wide ? 136 : 104),
            lineHeight: 1.1,
          }}
        >
          {headline}
        </div>
        <div
          style={{
            display: "flex",
            marginTop: 14,
            width: textWidth,
            height: 14,
            borderRadius: 7,
            overflow: "hidden",
            background: PAL.border,
          }}
        >
          {segments.map(({ share, color }) => (
            <div
              key={color}
              style={{
                display: "flex",
                width: Math.round(share * textWidth),
                height: 14,
                background: color,
              }}
            />
          ))}
        </div>
        <div
          style={{
            display: "flex",
            marginTop: 14,
            fontFamily: "Member",
            fontSize: wide ? 30 : 26,
          }}
        >
          {under}
        </div>
      </div>
      {art}
    </div>
  );
}

function ValuePanel({ value, wide }: { value: EmbedValue; wide: boolean }) {
  const { totalUsd, parts, top } = value;
  const share = (n: number) => (totalUsd > 0 ? n / totalUsd : 0);
  const shown = top.slice(0, wide ? TOP_OBJEKTS : 3);
  const width = wide ? 108 : 74;
  const height = Math.round((width * OBJEKT.height) / OBJEKT.width);
  // What's left is objekts listed too recently to know their sellers.
  const rest = totalUsd - parts.reduce((sum, p) => sum + p.usd, 0);
  return (
    <Panel
      wide={wide}
      label="Value"
      headline={usd(totalUsd)}
      segments={[
        ...parts.map((p) => ({ share: share(p.usd), color: p.color })),
        { share: share(Math.max(0, rest)), color: OTHER },
      ]}
      under={
        <div style={{ display: "flex", gap: wide ? 26 : 20 }}>
          {parts.map((p) => (
            <div key={p.label} style={{ display: "flex", color: p.color }}>
              {`${shortUsd(p.usd)} ${p.label}`}
            </div>
          ))}
        </div>
      }
      art={
        <div
          style={{
            display: "flex",
            justifyContent: "space-between",
            gap: wide ? 16 : 0,
          }}
        >
          {shown.map(({ image, price }, i) => (
            <div
              // biome-ignore lint/suspicious/noArrayIndexKey: static layout for OG image
              key={i}
              style={{
                display: "flex",
                flexDirection: wide ? "column" : "row",
                alignItems: "center",
                gap: wide ? 12 : 10,
              }}
            >
              {image ? (
                // biome-ignore lint/performance/noImgElement: OG images are rendered by Satori.
                <img
                  alt=""
                  src={image}
                  width={width}
                  height={height}
                  style={{ borderRadius: wide ? 9 : 6 }}
                />
              ) : (
                <div
                  style={{
                    display: "flex",
                    width,
                    height,
                    borderRadius: wide ? 9 : 6,
                    background: PAL.border,
                  }}
                />
              )}
              <div
                style={{
                  display: "flex",
                  fontFamily: "Member",
                  fontSize: wide ? 30 : 24,
                }}
              >
                {price}
              </div>
            </div>
          ))}
        </div>
      }
    />
  );
}

function ProgressPanel({
  progress,
  wide,
}: {
  progress: EmbedProgress;
  wide: boolean;
}) {
  const { member, owned, total, color, image } = progress;
  const size = wide ? PORTRAIT : 115;
  const portrait = image ? (
    // biome-ignore lint/performance/noImgElement: OG images are rendered by Satori.
    <img
      alt=""
      src={image}
      width={size}
      height={size}
      style={{ borderRadius: wide ? 20 : size / 2 }}
    />
  ) : null;
  return (
    <Panel
      wide={wide}
      label={wide ? member : "Collection"}
      headline={percentLabel(owned, total)}
      segments={[{ share: Math.min(1, owned / total), color }]}
      under={
        <div style={{ display: "flex", color: PAL.soft }}>
          {`${owned.toLocaleString("en-US")} / ${total.toLocaleString("en-US")} collected`}
        </div>
      }
      art={
        wide ? (
          portrait
        ) : (
          <div style={{ display: "flex", alignItems: "center", gap: 22 }}>
            {portrait}
            <div
              style={{ display: "flex", fontFamily: "Member", fontSize: 48 }}
            >
              {member}
            </div>
          </div>
        )
      }
    />
  );
}

export function CollectionEmbed({
  nickname,
  value,
  progress,
}: {
  nickname: string;
  value: EmbedValue | null;
  progress: EmbedProgress | null;
}) {
  const wide = !(value && progress);
  return (
    <div
      style={{
        display: "flex",
        flexDirection: "column",
        width: "100%",
        height: "100%",
        padding: CANVAS_PADDING,
        background: PAL.bg,
        color: PAL.fg,
        fontFamily: "Regular",
      }}
    >
      <div
        style={{
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          height: 72,
        }}
      >
        <div
          style={{
            display: "flex",
            fontFamily: "Member",
            fontSize: fontSizeFor(nickname, 860, 64),
          }}
        >
          {nickname}
        </div>
        <div
          style={{
            display: "flex",
            alignItems: "center",
            gap: 10,
            fontFamily: "Member",
            fontSize: 28,
            color: PAL.muted,
          }}
        >
          <LogoMark size={40} fill={PAL.fg} />
          objekt.my
        </div>
      </div>
      <div style={{ display: "flex", marginTop: 28, flex: 1, gap: GAP }}>
        {value && <ValuePanel value={value} wide={wide} />}
        {progress && <ProgressPanel progress={progress} wide={wide} />}
        {!value && !progress && (
          <div
            style={{
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              width: FULL_WIDTH,
              borderRadius: 20,
              border: `1px solid ${PAL.border}`,
              background: PAL.surface,
              fontSize: 34,
              color: PAL.muted,
            }}
          >
            Cosmo collection on objekt.my
          </div>
        )}
      </div>
    </div>
  );
}
