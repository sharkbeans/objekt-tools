import fs from "node:fs";
import path from "node:path";
import { ImageResponse } from "next/og";
import { type NextRequest, NextResponse } from "next/server";
import sharp from "sharp";
import {
  CONFIDENCE,
  type Derived,
  DOWN,
  derive,
  OTHER,
  SLOT,
  UP,
} from "@/components/inventory-value/derive";
import {
  asCurrency,
  type Money,
  money,
  totalFontSize,
} from "@/components/inventory-value/money";
import {
  resolveNickname,
  validateNickname,
} from "@/lib/cosmo/resolve-nickname";
import {
  getUsdRates,
  getWalletHistory,
  type InventoryValueResponse,
  type PricedTier,
  type ValuedCollection,
  type ValueTier,
  valueWallet,
} from "@/lib/inventory-value";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// The share card (concept C) as the inventory value page's link preview.
// GET /dev/inventory-value/og?nick=[&currency=KRW]  Dev only for now.

const PAL = {
  bg: "#050505",
  fg: "#ffffff",
  text: "rgba(255,255,255,0.8)",
  muted: "rgba(255,255,255,0.6)",
  faint: "rgba(255,255,255,0.4)",
  rule: "rgba(255,255,255,0.1)",
};
const THUMB_W = 150;
const THUMB_H = Math.round((THUMB_W * 8.5) / 5.5);
const HISTORY_ITEMS = 300;
/** Crawlers give up on slow images; past this, the card goes out without the line. */
const HISTORY_BUDGET_MS = 6000;
const SPARK_W = 170;
const SPARK_H = 48;

function readFont(filename: string): Buffer {
  return fs.readFileSync(path.join(process.cwd(), "public", filename));
}

/** Satori can't decode webp: normalize every thumbnail through sharp. */
async function loadThumbnail(url: string): Promise<string | null> {
  try {
    const res = await fetch(url, { signal: AbortSignal.timeout(4000) });
    if (!res.ok) return null;
    const png = await sharp(Buffer.from(await res.arrayBuffer()))
      .resize(THUMB_W * 2, THUMB_H * 2, { fit: "cover" })
      .png()
      .toBuffer();
    return `data:image/png;base64,${png.toString("base64")}`;
  } catch {
    return null;
  }
}

/** The 30-day price line, or null if it's too slow. */
async function loadPrices(
  data: InventoryValueResponse,
): Promise<number[] | null> {
  const items = data.collections
    .filter(
      (c): c is ValuedCollection & { slug: string; tier: PricedTier } =>
        c.slug !== null &&
        (c.tier === "liquid" || c.tier === "thin" || c.tier === "few"),
    )
    .slice(0, HISTORY_ITEMS)
    .map((c) => ({ slug: c.slug, owned: c.owned, tier: c.tier }));
  if (items.length === 0) return null;
  const history = getWalletHistory({ range: "30d", items })
    .then((h) => h.priceFloorUsd)
    .catch(() => null);
  const timeout = new Promise<null>((resolve) =>
    setTimeout(() => resolve(null), HISTORY_BUDGET_MS),
  );
  return Promise.race([history, timeout]);
}

function shortName(c: ValuedCollection) {
  const season = c.season.replace(
    /^([A-Za-z]+)0?(\d+)$/,
    (_, s: string, n: string) => `${s[0]}${n}`,
  );
  return `${c.member} ${season} ${c.collectionNo}`;
}

export async function GET(request: NextRequest) {
  if (process.env.NODE_ENV === "production") {
    return NextResponse.json({ error: "Not found" }, { status: 404 });
  }
  const nickname = request.nextUrl.searchParams.get("nick")?.trim() ?? "";

  const [regularFont, boldFont] = [
    readFont("og-regular.ttf"),
    readFont("og-bold.ttf"),
  ];

  // Always answer with an image: Discord caches a failed fetch, so a 404 or
  // 500 here would stick to the link long after an outage ends.
  let data: InventoryValueResponse | null = null;
  if (nickname && validateNickname(nickname)) {
    try {
      const resolved = await resolveNickname(nickname);
      if (resolved)
        data = await valueWallet(resolved.nickname, resolved.address);
    } catch {
      data = null;
    }
  }

  const currency =
    asCurrency(request.nextUrl.searchParams.get("currency")) ?? "USD";
  const rates =
    currency === "USD" ? null : await getUsdRates().catch(() => null);

  const body = data ? (
    await renderCard(data, derive(data), money(currency, rates))
  ) : (
    <Fallback nickname={nickname} />
  );

  return new ImageResponse(body, {
    width: 1200,
    height: 630,
    fonts: [
      { name: "Regular", data: regularFont, weight: 400 },
      { name: "Bold", data: boldFont, weight: 700 },
    ],
    headers: { "Cache-Control": "public, max-age=300" },
  });
}

async function renderCard(
  data: InventoryValueResponse,
  d: Derived,
  { format, short: usd, code }: Money,
) {
  const total = format(d.totalUsd);
  const top = d.priciest.slice(0, 5);
  const [prices, ...thumbs] = await Promise.all([
    loadPrices(data),
    ...top.slice(0, 3).map((c) => loadThumbnail(c.thumbnailImage)),
  ]);
  const change =
    prices && prices.length > 1 && prices[0] > 0
      ? prices[prices.length - 1] / prices[0] - 1
      : null;

  const members = d.members.filter((g) => g.valueUsd > 0);
  const split = [
    ...members.slice(0, 5).map((g, i) => ({
      key: g.key,
      valueUsd: g.valueUsd,
      color: SLOT[i] as string,
    })),
    ...(members.length > 5
      ? [
          {
            key: "Other",
            valueUsd: members.slice(5).reduce((s, g) => s + g.valueUsd, 0),
            color: OTHER,
          },
        ]
      : []),
  ];
  const share = (v: number) => (d.totalUsd > 0 ? v / d.totalUsd : 0);
  const fetched = new Date(data.marketFetchedAt).toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
    timeZone: "UTC",
  });

  return (
    <div
      style={{
        display: "flex",
        width: "100%",
        height: "100%",
        background: PAL.bg,
        color: PAL.fg,
        fontFamily: "Regular",
        padding: 48,
        gap: 48,
      }}
    >
      {/* Left: who, how much, how prices moved, member split */}
      <div style={{ display: "flex", flexDirection: "column", flex: 1 }}>
        <div style={{ display: "flex", gap: 10, fontSize: 20 }}>
          <span style={{ fontFamily: "Bold" }}>objekt.my</span>
          <span style={{ color: PAL.muted }}>·</span>
          <span style={{ color: PAL.muted }}>inventory value</span>
        </div>

        <div
          style={{
            display: "flex",
            marginTop: 40,
            fontSize: 28,
            fontFamily: "Bold",
          }}
        >
          {data.nickname}
        </div>
        <div
          style={{
            display: "flex",
            fontSize: totalFontSize(total),
            fontFamily: "Bold",
            lineHeight: 1,
            letterSpacing: -5,
          }}
        >
          {total}
        </div>
        <div
          style={{
            display: "flex",
            marginTop: 14,
            fontSize: 22,
            color: PAL.muted,
          }}
        >
          {`${data.totals.objekts.toLocaleString("en-US")} objekts · ${d.valuedObjekts.toLocaleString("en-US")} counted`}
        </div>

        {prices && (
          <div
            style={{
              display: "flex",
              alignItems: "center",
              gap: 20,
              marginTop: 30,
            }}
          >
            <Sparkline values={prices} />
            <div
              style={{
                display: "flex",
                alignItems: "center",
                gap: 8,
                fontSize: 20,
                color: PAL.muted,
              }}
            >
              Last 30d
              <ChangeBadge value={change} />
            </div>
          </div>
        )}

        <div
          style={{
            display: "flex",
            flexDirection: "column",
            gap: 12,
            marginTop: "auto",
          }}
        >
          <div
            style={{
              display: "flex",
              height: 12,
              borderRadius: 6,
              overflow: "hidden",
              gap: 2,
            }}
          >
            {split.map((s) => (
              <div
                key={s.key}
                style={{
                  display: "flex",
                  width: `${share(s.valueUsd) * 100}%`,
                  background: s.color,
                }}
              />
            ))}
          </div>
          <div
            style={{
              display: "flex",
              flexWrap: "wrap",
              columnGap: 22,
              rowGap: 6,
              fontSize: 19,
              color: PAL.text,
            }}
          >
            {split.map((s) => (
              <div
                key={s.key}
                style={{ display: "flex", alignItems: "center", gap: 7 }}
              >
                <div
                  style={{
                    display: "flex",
                    width: 11,
                    height: 11,
                    borderRadius: 2,
                    background: s.color,
                  }}
                />
                {s.key}
                <span style={{ color: PAL.muted }}>
                  {`${Math.round(share(s.valueUsd) * 100)}%`}
                </span>
              </div>
            ))}
          </div>
        </div>
      </div>

      {/* Right: most valuable */}
      <div style={{ display: "flex", flexDirection: "column", width: 482 }}>
        <div
          style={{
            display: "flex",
            fontSize: 15,
            fontFamily: "Bold",
            letterSpacing: 1.5,
            color: PAL.muted,
          }}
        >
          PRICIEST
        </div>
        <div style={{ display: "flex", gap: 16, marginTop: 16 }}>
          {top.slice(0, 3).map((c, i) => (
            <div
              key={c.collectionId}
              style={{
                display: "flex",
                flexDirection: "column",
                width: THUMB_W,
                gap: 6,
              }}
            >
              {thumbs[i] ? (
                // biome-ignore lint/performance/noImgElement: Satori requires plain <img>
                <img
                  src={thumbs[i] as string}
                  width={THUMB_W}
                  height={THUMB_H}
                  alt=""
                  style={{ borderRadius: 7 }}
                />
              ) : (
                <div
                  style={{
                    display: "flex",
                    width: THUMB_W,
                    height: THUMB_H,
                    borderRadius: 7,
                    background: "#1a1a1a",
                  }}
                />
              )}
              <div style={{ display: "flex", fontSize: 15, color: PAL.text }}>
                {shortName(c)}
              </div>
              <div
                style={{
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "space-between",
                }}
              >
                <span style={{ fontSize: 24, fontFamily: "Bold" }}>
                  {usd(c.priceUsd)}
                </span>
                <Bars tier={c.tier} />
              </div>
            </div>
          ))}
        </div>
        <div
          style={{ display: "flex", flexDirection: "column", marginTop: 14 }}
        >
          {top.slice(3, 5).map((c, i) => (
            <div
              key={c.collectionId}
              style={{
                display: "flex",
                justifyContent: "space-between",
                borderTop: `1px solid ${PAL.rule}`,
                padding: "8px 0",
                fontSize: 18,
                color: PAL.text,
              }}
            >
              <div style={{ display: "flex", gap: 10 }}>
                <span style={{ color: PAL.faint }}>{String(i + 4)}</span>
                {shortName(c)}
              </div>
              <span style={{ fontFamily: "Bold", color: PAL.fg }}>
                {usd(c.priceUsd)}
              </span>
            </div>
          ))}
        </div>
        <div
          style={{
            display: "flex",
            marginTop: "auto",
            fontSize: 14,
            lineHeight: 1.4,
            color: PAL.faint,
          }}
        >
          {`Lowest asking prices on objekt.top, ${fetched}. Asking prices, not sales. Non-transferable objekts not counted.${code === "USD" ? "" : ` Converted to ${code} at today's rate.`}`}
        </div>
      </div>
    </div>
  );
}

function Sparkline({ values }: { values: number[] }) {
  const min = Math.min(...values);
  const max = Math.max(...values);
  const span = max - min || 1;
  const points = values
    .map((v, i) => {
      const x = (i / Math.max(values.length - 1, 1)) * SPARK_W;
      const y = 3 + (1 - (v - min) / span) * (SPARK_H - 6);
      return `${x.toFixed(1)},${y.toFixed(1)}`;
    })
    .join(" ");
  return (
    <svg
      width={SPARK_W}
      height={SPARK_H}
      viewBox={`0 0 ${SPARK_W} ${SPARK_H}`}
      role="img"
      aria-label="Price line"
    >
      <polyline
        points={points}
        fill="none"
        stroke="#efefef"
        strokeWidth={2.5}
        strokeLinejoin="round"
      />
    </svg>
  );
}

/** Arrow drawn as SVG: the OG fonts have no ▲▼ glyphs. */
function ChangeBadge({ value }: { value: number | null }) {
  if (value === null || !Number.isFinite(value)) return null;
  const up = value > 0;
  const color = value === 0 ? PAL.muted : up ? UP : DOWN;
  return (
    <div
      style={{
        display: "flex",
        alignItems: "center",
        gap: 6,
        color,
        fontFamily: "Bold",
      }}
    >
      {value !== 0 && (
        <svg
          width={14}
          height={12}
          viewBox="0 0 14 12"
          role="img"
          aria-label={up ? "up" : "down"}
        >
          <polygon
            points={up ? "7,0 14,12 0,12" : "0,0 14,0 7,12"}
            fill={color}
          />
        </svg>
      )}
      {`${Math.abs(value * 100).toFixed(Math.abs(value) < 0.1 ? 1 : 0)}%`}
    </div>
  );
}

function Bars({ tier }: { tier: ValueTier }) {
  const { bars } = CONFIDENCE[tier];
  return (
    <div
      style={{ display: "flex", alignItems: "flex-end", gap: 2, height: 14 }}
    >
      {[1, 2, 3].map((n) => (
        <div
          key={n}
          style={{
            display: "flex",
            width: 4,
            height: Math.round((14 * n) / 3),
            borderRadius: 1,
            background: n <= bars ? PAL.fg : "rgba(255,255,255,0.2)",
          }}
        />
      ))}
    </div>
  );
}

function Fallback({ nickname }: { nickname: string }) {
  return (
    <div
      style={{
        display: "flex",
        flexDirection: "column",
        width: "100%",
        height: "100%",
        background: PAL.bg,
        color: PAL.fg,
        fontFamily: "Regular",
        padding: 56,
      }}
    >
      <div style={{ display: "flex", gap: 10, fontSize: 20 }}>
        <span style={{ fontFamily: "Bold" }}>objekt.my</span>
        <span style={{ color: PAL.muted }}>·</span>
        <span style={{ color: PAL.muted }}>inventory value</span>
      </div>
      <div
        style={{
          display: "flex",
          marginTop: "auto",
          fontSize: 64,
          fontFamily: "Bold",
        }}
      >
        {nickname || "Inventory value"}
      </div>
      <div
        style={{
          display: "flex",
          marginTop: 12,
          fontSize: 26,
          color: PAL.muted,
        }}
      >
        What your Cosmo objekts are worth at today's asking prices
      </div>
    </div>
  );
}
