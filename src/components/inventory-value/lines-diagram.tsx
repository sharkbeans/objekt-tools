/**
 * A sketch of the chart's two lines, for the tooltip that explains them:
 * "Current collection" follows prices alone, "Your wallet" follows the
 * same prices but steps up or down at each trade, and the two meet today.
 * The shaded gap between them is what the trades changed.
 */

const W = 264;
const H = 54;
// Trades: where the wallet steps, and how far below the collection it sits
// from there on (0 = holds everything it has today).
const STEPS = [
  { x: 0, gap: 26 },
  { x: 72, gap: 10 },
  { x: 136, gap: 18 },
  { x: 196, gap: 0 },
] as const;

/** Today's objekts at each day's price: a gentle drift upward. */
function price(x: number) {
  return 24 - 5 * Math.sin(x / 22) - x * 0.04;
}

function gapAt(x: number) {
  let gap: number = STEPS[0].gap;
  for (const step of STEPS) if (x >= step.x) gap = step.gap;
  return gap;
}

const xs = Array.from({ length: W / 4 + 1 }, (_, i) => i * 4);

function path(points: [number, number][]) {
  return points
    .map(([x, y], i) => `${i ? "L" : "M"}${x.toFixed(1)} ${y.toFixed(1)}`)
    .join(" ");
}

const collection: [number, number][] = xs.map((x) => [x, price(x)]);
// The wallet steps straight up or down at a trade (every step's x is on
// the 4px grid): a point on each side of it.
const wallet: [number, number][] = [];
for (const x of xs) {
  if (x > 0 && STEPS.some((s) => s.x === x)) {
    wallet.push([x, price(x) + gapAt(x - 1)]);
  }
  wallet.push([x, price(x) + gapAt(x)]);
}

export function LinesDiagram({
  wallet: walletColor,
  collection: collectionColor,
}: {
  wallet: string;
  collection: string;
}) {
  const gap = `${path(collection)} ${path([...wallet].reverse()).replace(/^M/, "L")} Z`;
  return (
    <svg
      aria-hidden
      viewBox={`0 0 ${W} ${H}`}
      className="block h-auto w-full overflow-visible"
    >
      <title>How the two lines move</title>
      <path d={gap} fill={walletColor} opacity={0.14} />
      <text
        x={26}
        y={price(26) + 17}
        fontSize={9}
        fill="currentColor"
        className="text-muted-foreground"
      >
        your trades
      </text>
      <path
        d={path(wallet)}
        fill="none"
        stroke={walletColor}
        strokeWidth={2}
        strokeLinejoin="round"
      />
      <path
        d={path(collection)}
        fill="none"
        stroke={collectionColor}
        strokeWidth={2}
        strokeDasharray="4 3"
      />
      {STEPS.filter((s) => s.x > 0).map((s) => (
        <circle
          key={s.x}
          cx={s.x}
          cy={price(s.x) + Math.min(gapAt(s.x), gapAt(s.x - 1))}
          r={2.5}
          fill={walletColor}
        />
      ))}
      <text
        x={W}
        y={price(W) - 6}
        fontSize={9}
        textAnchor="end"
        fill="currentColor"
        className="text-muted-foreground"
      >
        today
      </text>
    </svg>
  );
}
