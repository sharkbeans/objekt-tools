// Records whichever tab is on camera as timestamped JPEG frames (CDP
// screencast), plus a log of cursor motion, clicks and scenes. Nothing is
// drawn into the page: the editor renders the cursor and the camera from the
// log, so motion stays smooth whatever rate Chromium paints at.
import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";

export class Capture {
  constructor(dir) {
    this.dir = dir;
    this.framesDir = path.join(dir, "frames");
    rmSync(this.framesDir, { recursive: true, force: true });
    mkdirSync(this.framesDir, { recursive: true });
    this.frames = [];
    this.cursor = [];
    this.clicks = [];
    this.scenes = [];
    this.session = null;
    this.t0 = Date.now();
    this.recording = false;
  }

  now() {
    return Date.now() - this.t0;
  }

  /**
   * Point the camera at `page`, which must be the visible tab.
   *
   * `view` is the part of the page the camera may ever show (a 16:9 rect in
   * CSS pixels): the unzoomed shot fills the frame with it, and zoomed shots
   * stay inside it. It is how chrome nobody should see is kept out of frame.
   */
  async follow(page, view) {
    this.view = view;
    this.held = null;
    const previous = this.session;
    this.session = null;
    if (previous) {
      await previous.send("Page.stopScreencast").catch(() => {});
      await previous.detach().catch(() => {});
    }
    await page.bringToFront();
    const session = await page.context().newCDPSession(page);
    this.session = session;
    session.on("Page.screencastFrame", ({ data, sessionId, metadata }) => {
      void session
        .send("Page.screencastFrameAck", { sessionId })
        .catch(() => {});
      if (!this.recording || this.session !== session) return;
      // Cut scenes never reach the video, so keep them off the disk too, but
      // hold on to the latest picture: a page only sends frames when it
      // repaints, and the first shot after a cut must not show the last one
      // before it.
      if (this.scenes.at(-1)?.cut) {
        this.held = data;
        return;
      }
      this.write(data, Math.round(metadata.timestamp * 1000) - this.t0);
    });
    // Frames come at the device scale the browser really renders at; see
    // `launch` for why that is a forced scale and not an emulated one.
    await session.send("Page.startScreencast", {
      format: "jpeg",
      quality: 88,
      maxWidth: 3840,
      maxHeight: 2160,
      everyNthFrame: 1,
    });
    // An idle page sends nothing, so nudge a repaint to get a first frame.
    await page
      .evaluate(() => {
        const el = document.createElement("div");
        el.style.cssText =
          "position:fixed;left:0;top:0;width:1px;height:1px;opacity:.01;pointer-events:none";
        document.documentElement.append(el);
        requestAnimationFrame(() => requestAnimationFrame(() => el.remove()));
      })
      .catch(() => {});
  }

  start() {
    this.t0 = Date.now();
    this.recording = true;
  }

  write(data, t) {
    const file = `frames/${String(this.frames.length).padStart(5, "0")}.jpg`;
    writeFileSync(path.join(this.dir, file), Buffer.from(data, "base64"));
    this.frames.push({ t, file });
  }

  /** A scene: what it shows, where the camera should look, how fast to play. */
  scene(name, options = {}) {
    const last = this.scenes.at(-1);
    if (last && last.t1 == null) last.t1 = this.now();
    if (last?.cut && this.held && this.recording)
      this.write(this.held, this.now());
    this.held = null;
    this.scenes.push({
      name,
      t0: this.now(),
      t1: null,
      view: this.view,
      // After a cut the camera jumps to its shot rather than panning there
      // from a picture that is no longer on screen. A hold changed nothing
      // on screen, so the camera carries on as if it never happened.
      snap: !!last?.cut && !last.seamless,
      ...options,
    });
  }

  /**
   * Leave out the time until the next scene, while nothing on screen moves:
   * waiting on the page, measuring it. Unlike a cut, invisible in the video.
   */
  hold() {
    this.scene("hold", { cut: true, seamless: true });
  }

  /** Change the focus of the current scene without starting a new one. */
  focus(rect, zoom) {
    const last = this.scenes.at(-1);
    if (!last) return;
    last.focusChanges = [
      ...(last.focusChanges ?? []),
      { t: this.now(), rect, zoom },
    ];
  }

  async stop() {
    const last = this.scenes.at(-1);
    if (last && last.t1 == null) last.t1 = this.now();
    // Keep the final picture for a moment so the last frame has a duration.
    await new Promise((r) => setTimeout(r, 300));
    this.recording = false;
    const session = this.session;
    this.session = null;
    await session?.send("Page.stopScreencast").catch(() => {});
    await session?.detach().catch(() => {});
    const timeline = {
      duration: this.now(),
      frames: this.frames,
      cursor: this.cursor,
      clicks: this.clicks,
      scenes: this.scenes,
    };
    writeFileSync(
      path.join(this.dir, "timeline.json"),
      JSON.stringify(timeline),
    );
    return timeline;
  }
}

const ease = (t) => (t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2);

/** A cursor that glides with an eased, slightly curved path. */
export class Cursor {
  constructor(capture, start = { x: 960, y: 540 }) {
    this.capture = capture;
    this.x = start.x;
    this.y = start.y;
  }

  log() {
    this.capture.cursor.push({ t: this.capture.now(), x: this.x, y: this.y });
  }

  async moveTo(page, x, y, ms = 750) {
    const from = { x: this.x, y: this.y };
    const dx = x - from.x;
    const dy = y - from.y;
    // Bow the path a little to one side, like a hand would.
    const bow = Math.min(80, Math.hypot(dx, dy) * 0.12);
    const nx = -dy / (Math.hypot(dx, dy) || 1);
    const ny = dx / (Math.hypot(dx, dy) || 1);
    const steps = Math.max(8, Math.round(ms / 16));
    const begin = Date.now();
    for (let i = 1; i <= steps; i++) {
      const p = ease(i / steps);
      const arc = Math.sin(Math.PI * p) * bow;
      this.x = from.x + dx * p + nx * arc;
      this.y = from.y + dy * p + ny * arc;
      await page.mouse.move(this.x, this.y);
      this.log();
      const due = begin + (ms * i) / steps;
      const wait = due - Date.now();
      if (wait > 0) await new Promise((r) => setTimeout(r, wait));
    }
  }

  async moveToBox(page, box, ms) {
    await this.moveTo(page, box.x + box.width / 2, box.y + box.height / 2, ms);
  }

  async click(page) {
    this.capture.clicks.push({ t: this.capture.now(), x: this.x, y: this.y });
    await page.mouse.down();
    await new Promise((r) => setTimeout(r, 70));
    await page.mouse.up();
  }

  /** Hold still (and keep logging position, so the editor knows). */
  async rest(ms) {
    this.log();
    await new Promise((r) => setTimeout(r, ms));
    this.log();
  }
}
