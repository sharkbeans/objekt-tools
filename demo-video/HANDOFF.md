# Handoff: Objekt Match promo, new UI (30 Nov 2026)

The promo is re-recorded on the new UI and rendered. **What's left: the captions.**
Change the words in `config.json` → `captions` and re-render. No new recording is needed.

## What's done
- Recorded on Objekt Match **1.5.0**, the Chrome Web Store build (copied into
  `extension/`, which is in the zip, not in git). Search: `sy dd101-105`, which
  is SeoYeon DD101–105 and found 775 posts. Cosmo inventory: `SoupRKnowva`.
  Picked card: SeoYeon DD102, with 22 traders to contact.
- Rendered: `out/promo.mp4` with the old captions and `out/promo-no-captions.mp4`,
  both 1920×1080, 60 fps, **30.633 s**.
- Each of the 8 music cuts of the old promo is laid on the new video unchanged,
  because all of them are 30.633 s too.

## Get set up (other machine)
1. Check out branch `promo-video-new-ui`, then run `npm install` in the repo root.
   `render.mjs` imports `sharp` from the app's dependencies.
2. `cd demo-video && npm install` (Remotion). `ffmpeg` must be on PATH for `music.mjs`.
3. Unzip `objekt-match-promo-handoff.zip` into `demo-video/`. That restores
   `out/timeline.json`, `out/frames/` (820 4K JPEGs), `music/` (8 tracks),
   `extension/` (1.5.0) and `videos/` (the finished cuts, for reference).

## Change the captions
`config.json` → `captions`, keyed by scene. An empty string `""` hides that
scene's caption. Neighbouring scenes with the same text share one pill, as
`search`/`searching` and `to-traders`/`trader` do now.

| Scene | Starts | Shows | Current caption |
|---|---|---|---|
| flagged | 0.0s | A Discord post the extension flags | Posts that want your cards get flagged |
| open | 2.3s | The panel opens over Discord | Open Objekt Match right inside Discord |
| type | 4.5s | "sy dd101-105" pasted, five cards appear | Paste the cards you're hunting for |
| search | 6.8s | Search 5 codes is clicked | It searches Discord for every card |
| searching | 8.5s | The panel drives Discord's search | It searches Discord for every card |
| results | 12.0s | Count badges on the cards, 775 posts | Every card counted from real posts |
| open-match | 13.7s | Open in match is clicked | Send them to objekt.my/match |
| match | 14.8s | /match with My objekts and Their objekts | Checked against your Cosmo collection |
| wants | 16.4s | SeoYeon DD102 picked | Pick a card you're after |
| offer | 19.6s | Your cards they want light up | ...and see which of your cards they'd take |
| to-traders | 22.5s | "22 matches found" clicked, scrolls down | One click to the right trader |
| trader | 25.7s | A trader card, Jump to message clicked | One click to the right trader |
| message | 27.6s | Discord, scrolled to their post | Straight back to their post |

`node render.mjs` prints the exact start of each scene.

Then:
```sh
cd demo-video
node render.mjs --still     # review: out/still-promo-<n>.png, one per scene
node render.mjs             # out/promo.mp4
node music.mjs              # out/cuts/<track>.mp4, one per music cut
```
A version without captions: `node render.mjs --no-captions`, then
`node music.mjs out/promo-no-captions.mp4`, which writes to `out/cuts-no-captions/`.

Don't touch `speeds` in `config.json`. They are set so the video is exactly
30.633 s, the length of the music. Changing them moves the beats off the music.

The caption style (Segoe UI 38px/600 white on a dark pill, bottom centre) is in
`editor/Promo.tsx`. Segoe UI ships with Windows; on another OS the render falls
back to the system sans-serif, so render on Windows to match.

## Re-recording (only if the footage has to change)
It needs `.profile/`, a Chromium profile logged in to the burner Discord
account. That profile is deliberately **not** in the zip, because it holds a live
Discord session. Run `node login.mjs` once and log in by hand, then
`node record.mjs`, which takes about 4 minutes, most of it the search. Setup is
off camera: it loads the Cosmo inventory, accepts the search agreement and
hides Discord's "shown on web pages" notice. Searching automates Discord,
which its terms do not allow, so use a burner. Space takes ~10+ minutes apart.
