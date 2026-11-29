// Lays each track in music/ under a rendered video, unchanged.
//   node music.mjs                         -> out/cuts/<track>.mp4 from out/promo.mp4
//   node music.mjs out/promo-no-captions.mp4 -> out/cuts-no-captions/<track>.mp4
// The tracks are the eight music cuts of the original promo, each exactly as
// long as the video (30.633 s), so nothing is trimmed or padded.
import { execFileSync } from "node:child_process";
import { mkdirSync, readdirSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const video = path.resolve(here, process.argv[2] ?? "out/promo.mp4");
const name = path.basename(video, ".mp4").replace(/^promo/, "cuts");
const dir = path.join(here, "out", name);
mkdirSync(dir, { recursive: true });
for (const track of readdirSync(path.join(here, "music"))) {
  if (!track.endsWith(".m4a")) continue;
  const file = path.join(dir, track.replace(/\.m4a$/, ".mp4"));
  execFileSync("ffmpeg", [
    "-v",
    "error",
    "-y",
    "-i",
    video,
    "-i",
    path.join(here, "music", track),
    "-map",
    "0:v:0",
    "-map",
    "1:a:0",
    "-c",
    "copy",
    "-movflags",
    "+faststart",
    file,
  ]);
  console.log(file);
}
