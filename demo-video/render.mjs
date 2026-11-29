// Turns out/timeline.json into an edit (which source time plays when, where
// the camera looks, which caption is up) and renders it with Remotion.
//   node render.mjs            -> out/promo.mp4, the captioned social cut
//   node render.mjs --still    -> a still per scene of it, for review
//   node render.mjs --clips    -> out/clips/: the /match page's three demo
//                                 clips, cut from the same take, plus posters
//   node render.mjs --clips --still -> a still per scene of those
import { copyFileSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { bundle } from "@remotion/bundler";
import {
  renderMedia,
  renderStill,
  selectComposition,
} from "@remotion/renderer";
// From the app's own dependencies, a directory up.
import sharp from "sharp";

// --no-captions: the same cut without the caption pills.
const noCaptions = process.argv.includes("--no-captions");
const here = path.dirname(fileURLToPath(import.meta.url));
const out = path.join(here, "out");
const timeline = JSON.parse(
  readFileSync(path.join(out, "timeline.json"), "utf8"),
);
// Per-scene playback speeds, so pacing can be tuned without another take, and
// which scenes make up each /match clip.
// `captions` replaces a scene's caption by scene name ("" hides it), so the
// words can change without another take.
const {
  speeds = {},
  clips = {},
  captions = {},
} = JSON.parse(readFileSync(path.join(here, "config.json"), "utf8"));
copyFileSync(
  path.join(
    here,
    "..",
    "extensions",
    "discord-capture",
    "icons",
    "icon-128.png",
  ),
  path.join(out, "icon.png"),
);

/**
 * The edit for the scenes named in `only` (every kept scene if null): laid
 * end to end at their own speeds, with the camera and clicks mapped onto it.
 */
function build(only, { fps, bare }) {
  const scenes = timeline.scenes.filter(
    (scene) => !scene.cut && (!only || only.includes(scene.name)),
  );
  const segments = [];
  let cursor = 0;
  for (const scene of scenes) {
    const length = scene.t1 - scene.t0;
    const speed = scene.out
      ? length / scene.out
      : (speeds[scene.name] ?? scene.speed ?? 1);
    segments.push({
      name: scene.name,
      srcStart: scene.t0,
      srcEnd: scene.t1,
      outStart: cursor,
      outEnd: cursor + length / speed,
      speed,
      caption: noCaptions
        ? null
        : (captions[scene.name] ?? scene.caption ?? null) || null,
    });
    cursor += length / speed;
  }
  const srcToOut = (t) => {
    for (const s of segments)
      if (t >= s.srcStart && t <= s.srcEnd)
        return s.outStart + (t - s.srcStart) / s.speed;
    return null;
  };
  // Camera keyframes in output time. A scene's focus applies from its start;
  // focus changes inside a scene apply from when they happened.
  const camera = [];
  for (const scene of scenes) {
    const view = scene.view ?? null;
    camera.push({
      t: srcToOut(scene.t0),
      rect: scene.focus ?? null,
      zoom: scene.zoom ?? null,
      view,
      // The opening shot, and every shot after a cut, starts in place.
      snap: !camera.length || !!scene.snap,
    });
    for (const change of scene.focusChanges ?? []) {
      const t = srcToOut(change.t);
      if (t != null)
        camera.push({
          t,
          rect: change.rect ?? null,
          zoom: change.zoom ?? null,
          view,
          snap: false,
        });
    }
  }
  const clicks = timeline.clicks
    .map((c) => ({ ...c, out: srcToOut(c.t) }))
    .filter((c) => c.out != null);
  return {
    fps,
    bare,
    intro: 0,
    outro: 0,
    total: cursor,
    segments,
    camera,
    clicks,
    cursor: timeline.cursor,
    frames: timeline.frames,
  };
}

function describe(name, props) {
  console.log(`${name}:`);
  for (const s of props.segments)
    console.log(
      `${(s.outStart / 1000).toFixed(1).padStart(6)}s  ${s.name}  x${s.speed.toFixed(2)}`,
    );
  console.log(`  total ${(props.total / 1000).toFixed(1)}s`);
}

const serveUrl = await bundle({
  entryPoint: path.join(here, "editor", "index.ts"),
  publicDir: out,
});

async function stills(name, props) {
  const composition = await selectComposition({
    serveUrl,
    id: "Promo",
    inputProps: props,
  });
  const marks = props.segments.map((s) => (s.outStart + s.outEnd) / 2);
  for (const [i, ms] of marks.entries()) {
    const file = path.join(out, `still-${name}-${i}.png`);
    await renderStill({
      composition,
      serveUrl,
      output: file,
      frame: Math.min(
        composition.durationInFrames - 1,
        Math.round((ms / 1000) * props.fps),
      ),
      inputProps: props,
    });
    console.log(file);
  }
}

async function video(file, props, options = {}) {
  const composition = await selectComposition({
    serveUrl,
    id: "Promo",
    inputProps: props,
  });
  await renderMedia({
    composition,
    serveUrl,
    codec: "h264",
    outputLocation: file,
    inputProps: props,
    onProgress: ({ progress }) =>
      process.stdout.write(`\r${Math.round(progress * 100)}%`),
    ...options,
  });
  console.log(`\n${file}`);
  return composition;
}

const still = process.argv.includes("--still");

if (process.argv.includes("--clips")) {
  const dir = path.join(out, "clips");
  mkdirSync(dir, { recursive: true });
  for (const [name, scenes] of Object.entries(clips)) {
    // 30fps and 1600 wide, like the clips they replace: they play in a
    // stage on the page, where file size matters more than 60fps.
    const props = build(scenes, { fps: 30, bare: true });
    describe(name, props);
    if (still) {
      await stills(name, props);
      continue;
    }
    const composition = await video(path.join(dir, `${name}.mp4`), props, {
      scale: 1600 / 1920,
      crf: 23,
      x264Preset: "slow",
    });
    // The poster is the clip's first frame exactly: it stands in while the
    // clip loads and for anyone who prefers reduced motion.
    const png = path.join(dir, `${name}-poster.png`);
    await renderStill({
      composition,
      serveUrl,
      output: png,
      frame: 0,
      scale: 1600 / 1920,
      inputProps: props,
    });
    // Remotion's ffmpeg has no WebP encoder; the app's sharp does.
    await sharp(png)
      .webp({ quality: 82 })
      .toFile(path.join(dir, `${name}-poster.webp`));
  }
} else {
  const props = build(null, { fps: 60, bare: false });
  describe("promo", props);
  writeFileSync(
    path.join(out, "edit.json"),
    JSON.stringify({ ...props, frames: undefined, cursor: undefined }, null, 1),
  );
  if (still) await stills("promo", props);
  else
    await video(
      path.join(out, noCaptions ? "promo-no-captions.mp4" : "promo.mp4"),
      props,
      { crf: 16 },
    );
}
