import type React from "react";
import {
  AbsoluteFill,
  Easing,
  Img,
  interpolate,
  staticFile,
  useCurrentFrame,
} from "remotion";

type Rect = { x: number; y: number; width: number; height: number };
type Segment = {
  name: string;
  srcStart: number;
  srcEnd: number;
  outStart: number;
  outEnd: number;
  speed: number;
  caption: string | null;
};
export type PromoProps = {
  fps: number;
  intro: number;
  outro: number;
  total: number;
  segments: Segment[];
  camera: {
    t: number;
    rect: Rect | null;
    zoom: number | null;
    /** What of the page the camera may show; the whole frame if null. */
    view: Rect | null;
    /** Jump here instead of moving: the picture changed under the camera. */
    snap: boolean;
  }[];
  clicks: { t: number; out: number; x: number; y: number }[];
  cursor: { t: number; x: number; y: number }[];
  frames: { t: number; file: string }[];
  /** The footage alone, edge to edge: no backdrop, frame or captions. For
   * clips that sit inside someone else's page, which says what they show. */
  bare?: boolean;
};

const W = 1920;
const H = 1080;
const CARD = 0.87;
const MOVE = 900;
// The cursor's size on screen, relative to the page at 1x. Counter-scaled by
// the zoom so a close-up does not turn it into a giant arrow.
const POINTER = 1.3;
const smooth = Easing.bezier(0.65, 0, 0.35, 1);
const font = '"Segoe UI Variable Display","Segoe UI",system-ui,sans-serif';

function lastAtOrBefore<T extends { t: number }>(list: T[], t: number): number {
  let lo = 0;
  let hi = list.length - 1;
  let found = -1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (list[mid].t <= t) {
      found = mid;
      lo = mid + 1;
    } else hi = mid - 1;
  }
  return found;
}

type View = { cx: number; cy: number; s: number };
const SCREEN: Rect = { x: 0, y: 0, width: W, height: H };
const FULL: View = { cx: W / 2, cy: H / 2, s: 1 };

const clamp = (v: number, lo: number, hi: number) =>
  lo > hi ? (lo + hi) / 2 : Math.min(hi, Math.max(lo, v));

/**
 * The camera for a shot: `rect` filling the frame (with a little air), no
 * closer than `zoom`, and never showing anything outside `bounds`. With no
 * rect it is `bounds` itself, which is the widest the camera ever goes.
 */
function viewFor(
  rect: Rect | null,
  zoom: number | null,
  bounds = SCREEN,
): View {
  const base = W / bounds.width;
  let s = base;
  let cx = bounds.x + bounds.width / 2;
  let cy = bounds.y + bounds.height / 2;
  if (rect) {
    const pad = 1.08;
    const fit = Math.min(W / (rect.width * pad), H / (rect.height * pad));
    s = Math.max(base, Math.min(zoom ?? 2, fit));
    cx = rect.x + rect.width / 2;
    cy = rect.y + rect.height / 2;
  }
  const halfW = W / 2 / s;
  const halfH = H / 2 / s;
  return {
    s,
    cx: clamp(cx, bounds.x + halfW, bounds.x + bounds.width - halfW),
    cy: clamp(cy, bounds.y + halfH, bounds.y + bounds.height - halfH),
  };
}

function cameraAt(camera: PromoProps["camera"], t: number): View {
  const i = lastAtOrBefore(camera, t);
  if (i < 0) return FULL;
  const shot = camera[i];
  const to = viewFor(shot.rect, shot.zoom, shot.view ?? SCREEN);
  if (i === 0 || shot.snap) return to;
  // Where the previous move ended up, allowing for it being cut short.
  const from = cameraAt(camera, shot.t - 0.001);
  const p = smooth(Math.min(1, Math.max(0, (t - camera[i].t) / MOVE)));
  // Scale moves in log space so zooming in and out feel symmetric.
  const s = Math.exp(
    Math.log(from.s) + (Math.log(to.s) - Math.log(from.s)) * p,
  );
  return {
    s,
    cx: from.cx + (to.cx - from.cx) * p,
    cy: from.cy + (to.cy - from.cy) * p,
  };
}

function cursorAt(cursor: PromoProps["cursor"], t: number) {
  const i = lastAtOrBefore(cursor, t);
  if (i < 0) return null;
  const a = cursor[i];
  const b = cursor[i + 1];
  if (!b || b.t === a.t) return { x: a.x, y: a.y };
  const p = Math.min(1, (t - a.t) / (b.t - a.t));
  return { x: a.x + (b.x - a.x) * p, y: a.y + (b.y - a.y) * p };
}

const Arrow: React.FC<{ press: number }> = ({ press }) => (
  <svg
    width={30}
    height={42}
    viewBox="0 0 30 42"
    style={{
      transform: `scale(${1 - press * 0.18})`,
      transformOrigin: "3px 3px",
      filter: "drop-shadow(0 3px 5px rgba(0,0,0,.45))",
    }}
    aria-hidden="true"
  >
    <path
      d="M3 3 L3 33 L10.5 26 L15.5 38 L20.5 36 L15.5 24.5 L25.5 24.5 Z"
      fill="#111"
      stroke="#fff"
      strokeWidth={2.4}
      strokeLinejoin="round"
    />
  </svg>
);

const Background: React.FC = () => (
  <AbsoluteFill
    style={{
      background:
        "radial-gradient(1200px 800px at 15% 10%, #4f46e5 0%, transparent 60%), radial-gradient(1000px 700px at 90% 95%, #7c3aed 0%, transparent 55%), #0b0b14",
    }}
  />
);

const Title: React.FC<{ t: number; length: number; outro?: boolean }> = ({
  t,
  length,
  outro,
}) => {
  const enter = interpolate(t, [0, 500], [0, 1], {
    extrapolateLeft: "clamp",
    extrapolateRight: "clamp",
    easing: smooth,
  });
  const leave = outro
    ? 1
    : interpolate(t, [length - 450, length], [1, 0], {
        extrapolateLeft: "clamp",
        extrapolateRight: "clamp",
      });
  return (
    <AbsoluteFill
      style={{
        alignItems: "center",
        justifyContent: "center",
        flexDirection: "column",
        gap: 26,
        opacity: enter * leave,
        transform: `translateY(${(1 - enter) * 24}px) scale(${outro ? 1 : 1 + (1 - leave) * 0.04})`,
        fontFamily: font,
        color: "#fff",
      }}
    >
      <div style={{ display: "flex", alignItems: "center", gap: 28 }}>
        <Img
          src={staticFile("icon.png")}
          style={{ width: 112, height: 112, borderRadius: 26 }}
        />
        <div style={{ fontSize: 108, fontWeight: 700, letterSpacing: -2 }}>
          Objekt Match
        </div>
      </div>
      <div style={{ fontSize: 44, color: "#c7d2fe", fontWeight: 500 }}>
        {outro
          ? "Stop scrolling trade channels. Let the matches find you."
          : "Find trades on Discord. Match them on objekt.my."}
      </div>
      {outro && (
        <div
          style={{
            marginTop: 18,
            padding: "16px 34px",
            borderRadius: 999,
            background: "#4f46e5",
            fontSize: 36,
            fontWeight: 600,
            boxShadow: "0 10px 40px rgba(79,70,229,.6)",
          }}
        >
          Browser extension for Chrome &amp; Firefox · objekt.my
        </div>
      )}
    </AbsoluteFill>
  );
};

export const Promo: React.FC<PromoProps> = (props) => {
  const frame = useCurrentFrame();
  const t = (frame / props.fps) * 1000;
  const { segments, intro, outro, total } = props;
  const footageEnd = total - outro;

  // Source time on screen right now.
  const seg =
    segments.find((s) => t >= s.outStart && t < s.outEnd) ??
    (t < intro ? segments[0] : segments.at(-1));
  const src = seg
    ? Math.min(
        seg.srcEnd,
        Math.max(seg.srcStart, seg.srcStart + (t - seg.outStart) * seg.speed),
      )
    : 0;
  const fi = Math.max(0, lastAtOrBefore(props.frames, src));
  const image = props.frames[fi];

  const view = cameraAt(props.camera, Math.min(Math.max(t, intro), footageEnd));
  const pointer =
    t >= intro && t < footageEnd ? cursorAt(props.cursor, src) : null;
  const press = props.clicks.reduce((acc, c) => {
    const age = t - c.out;
    return age > -60 && age < 220
      ? Math.max(acc, 1 - Math.abs(age - 60) / 160)
      : acc;
  }, 0);

  // Caption runs: consecutive segments sharing a caption read as one.
  let caption: string | null = null;
  let capOpacity = 0;
  const bare = props.bare === true;
  const card = bare ? 1 : CARD;
  if (!bare && seg?.caption && t >= intro && t < footageEnd) {
    const i = segments.indexOf(seg);
    let a = i;
    let b = i;
    while (a > 0 && segments[a - 1].caption === seg.caption) a--;
    while (b < segments.length - 1 && segments[b + 1].caption === seg.caption)
      b++;
    const start = segments[a].outStart;
    const end = segments[b].outEnd;
    caption = seg.caption;
    capOpacity = Math.min(1, (t - start) / 250, (end - t) / 250);
  }

  const cardIn = interpolate(t, [intro - 450, intro + 150], [0, 1], {
    extrapolateLeft: "clamp",
    extrapolateRight: "clamp",
    easing: smooth,
  });
  const cardOut = interpolate(t, [footageEnd - 100, footageEnd + 400], [1, 0], {
    extrapolateLeft: "clamp",
    extrapolateRight: "clamp",
    easing: smooth,
  });
  // Without title cards there is nothing to fade from or to.
  const cardShow = Math.min(intro ? cardIn : 1, outro ? cardOut : 1);

  return (
    <AbsoluteFill style={{ fontFamily: font }}>
      {!bare && <Background />}
      {t < intro && <Title t={t} length={intro} />}
      {t >= footageEnd && <Title t={t - footageEnd} length={outro} outro />}
      {cardShow > 0 && image && (
        <AbsoluteFill
          style={{
            opacity: cardShow,
            transform: `scale(${0.94 + 0.06 * cardShow})`,
            filter: cardShow < 1 ? `blur(${(1 - cardShow) * 8}px)` : undefined,
          }}
        >
          <div
            style={{
              position: "absolute",
              left: (W * (1 - card)) / 2,
              top: (H * (1 - card)) / 2 - (bare ? 0 : 10),
              width: W * card,
              height: H * card,
              borderRadius: bare ? 0 : 18,
              overflow: "hidden",
              boxShadow: bare
                ? undefined
                : "0 30px 90px rgba(0,0,0,.55), 0 0 0 1px rgba(255,255,255,.08)",
              background: "#000",
            }}
          >
            <div
              style={{
                width: W,
                height: H,
                transformOrigin: "0 0",
                transform: `scale(${card}) translate(${W / 2 - view.cx * view.s}px, ${H / 2 - view.cy * view.s}px) scale(${view.s})`,
              }}
            >
              <Img
                src={staticFile(image.file)}
                style={{ width: W, height: H, display: "block" }}
              />
              {props.clicks.map((c) => {
                const age = t - c.out;
                if (age < 0 || age > 600) return null;
                const p = age / 600;
                const size = (68 * POINTER) / view.s;
                return (
                  <div
                    key={`${c.t}`}
                    style={{
                      position: "absolute",
                      left: c.x - size / 2,
                      top: c.y - size / 2,
                      width: size,
                      height: size,
                      borderRadius: "50%",
                      border: "3px solid rgba(165,180,252,.95)",
                      background: "rgba(99,102,241,.25)",
                      opacity: 1 - p,
                      transform: `scale(${0.3 + p * 0.9})`,
                    }}
                  />
                );
              })}
              {pointer && (
                <div
                  style={{
                    position: "absolute",
                    left: pointer.x - 3,
                    top: pointer.y - 3,
                    transform: `scale(${POINTER / view.s})`,
                    transformOrigin: "3px 3px",
                  }}
                >
                  <Arrow press={press} />
                </div>
              )}
            </div>
          </div>
          {caption && (
            <div
              style={{
                position: "absolute",
                left: 0,
                right: 0,
                bottom: 22,
                display: "flex",
                justifyContent: "center",
                opacity: capOpacity,
                transform: `translateY(${(1 - capOpacity) * 12}px)`,
              }}
            >
              <div
                style={{
                  padding: "14px 30px",
                  borderRadius: 16,
                  background: "rgba(10,10,20,.82)",
                  border: "1px solid rgba(255,255,255,.12)",
                  color: "#fff",
                  fontSize: 38,
                  fontWeight: 600,
                  letterSpacing: -0.3,
                  boxShadow: "0 12px 40px rgba(0,0,0,.5)",
                }}
              >
                {caption}
              </div>
            </div>
          )}
        </AbsoluteFill>
      )}
    </AbsoluteFill>
  );
};
