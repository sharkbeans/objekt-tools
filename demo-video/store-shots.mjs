// Chrome Web Store screenshots from the recorded take: 1280x800, 24-bit PNG
// (no alpha), each a crop of a 4K capture frame under a headline.
//   node store-shots.mjs [outDir]   -> out/store/ by default
import { mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { chromium } from "@playwright/test";
import sharp from "sharp";

const here = path.dirname(fileURLToPath(import.meta.url));
const out = path.join(here, "out");
const dest = path.resolve(process.argv[2] ?? path.join(out, "store"));
const timeline = JSON.parse(
  readFileSync(path.join(out, "timeline.json"), "utf8"),
);

// `crop` is in CSS pixels of the 1920x1080 viewport; `at` is ms before the
// scene's end. The image box is 1152x600, so crops keep that 1.92 ratio.
const shots = [
  {
    scene: "results",
    title: "Search Discord for every card you're hunting",
    sub: "Paste your wants, and Objekt Match reads every trade post in the channel.",
    crop: { x: 640, y: 40, w: 1280 },
  },
  {
    scene: "match",
    title: "Checked against your Cosmo collection",
    sub: "See which trade posts want cards you already own.",
    crop: { x: 200, y: 60, w: 1520 },
  },
  {
    scene: "offer",
    title: "Pick a card, see what they'd take for it",
    sub: "Your side updates to the cards that card's owners are after.",
    crop: { x: 200, y: 60, w: 1520 },
  },
  {
    scene: "to-traders",
    title: "One click to the right trader",
    sub: "Every trader who has your want and wants your cards, side by side.",
    crop: { x: 230, y: 110, w: 1480 },
  },
  {
    scene: "flagged",
    title: "Posts that want your cards get flagged",
    sub: "Scroll Discord as usual. Matching posts are marked as you go.",
    crop: { x: 330, y: 190, w: 880 },
  },
];

const W = 1280;
const H = 800;
const BOX = { x: 64, y: 168, w: 1152, h: 600 };

function frameAt(scene, before = 150) {
  const s = timeline.scenes.find((x) => x.name === scene);
  const at = s.t1 - before;
  let best = timeline.frames[0];
  for (const f of timeline.frames) if (f.t <= at) best = f;
  return path.join(out, best.file);
}

function page(shot) {
  const s = BOX.w / shot.crop.w;
  const img = pathToFileURL(frameAt(shot.scene)).href;
  const icon = pathToFileURL(path.join(out, "icon.png")).href;
  return `<!doctype html><html><head><meta charset="utf-8"><style>
  html,body{margin:0;width:${W}px;height:${H}px;overflow:hidden}
  body{font-family:"Segoe UI Variable Display","Segoe UI",system-ui,sans-serif;color:#fff;
    background:radial-gradient(900px 600px at 10% 0%,#4f46e5 0%,transparent 60%),
      radial-gradient(800px 560px at 95% 105%,#7c3aed 0%,transparent 55%),#0b0b14}
  .head{position:absolute;left:${BOX.x}px;right:${BOX.x}px;top:40px}
  .kicker{display:flex;align-items:center;gap:10px;font-size:17px;font-weight:600;color:#c7d2fe}
  .kicker img{width:24px;height:24px;border-radius:6px}
  h1{margin:10px 0 0;font-size:40px;font-weight:700;letter-spacing:-.5px;line-height:1.1}
  p{margin:8px 0 0;font-size:19px;color:#c7d2fe}
  .shot{position:absolute;left:${BOX.x}px;top:${BOX.y}px;width:${BOX.w}px;height:${BOX.h}px;
    border-radius:14px;overflow:hidden;background:#000 url("${img}") no-repeat;
    background-size:${1920 * s}px ${1080 * s}px;
    background-position:${-shot.crop.x * s}px ${-shot.crop.y * s}px;
    box-shadow:0 24px 70px rgba(0,0,0,.6),0 0 0 1px rgba(255,255,255,.1)}
  </style></head><body>
  <div class="head"><div class="kicker"><img src="${icon}">Objekt Match</div>
  <h1>${shot.title}</h1><p>${shot.sub}</p></div>
  <div class="shot"></div></body></html>`;
}

mkdirSync(dest, { recursive: true });
const browser = await chromium.launch();
const tab = await browser.newPage({
  viewport: { width: W, height: H },
  deviceScaleFactor: 1,
});
for (const [i, shot] of shots.entries()) {
  // A file page, so it may load the file:// frames.
  const html = path.join(out, "store-shot.html");
  writeFileSync(html, page(shot));
  await tab.goto(pathToFileURL(html).href, { waitUntil: "load" });
  rmSync(html);
  const png = await tab.screenshot({ type: "png" });
  const file = path.join(dest, `${i + 1}-${shot.scene}.png`);
  await sharp(png).removeAlpha().png().toFile(file);
  console.log(file);
}
await browser.close();
