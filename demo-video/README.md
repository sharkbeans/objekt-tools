# Promo video

Picking this up on another machine? Start with [HANDOFF.md](./HANDOFF.md).

Records the Objekt Match extension on real Discord and objekt.my/match, then
edits it into a ~30s 1080p60 promo with Remotion (zooms, cursor, captions).

```sh
cd demo-video
npm install
node login.mjs        # once: log the burner Discord account in, then close the window
node record.mjs       # off-camera setup, then a recorded take -> out/timeline.json + out/frames/
node render.mjs --still   # review stills -> out/still-*.png
node render.mjs       # -> out/promo.mp4 (--no-captions: out/promo-no-captions.mp4)
node music.mjs        # -> out/cuts/: the video under each track in music/
node render.mjs --clips   # -> out/clips/: the three /match demo clips + posters
                          #    (copy into ../public/extension/)
```

- `config.json`: `clips` lists the scenes in each /match clip; channel URL, wants typed on camera, Cosmo nickname, pages per
  objekt, and per-scene playback `speeds` (retime without another take).
- `record.mjs` holds the storyline: each `capture.scene(...)` names a scene, its
  caption, where the camera looks (`focus`, `zoom`), and whether it is `cut`.
- Nothing is drawn into the page; the cursor and camera are rendered from the
  log in `editor/Promo.tsx`. The logged-in account is blurred via injected CSS.
- Searching automates Discord, which its terms do not allow: use a burner.
