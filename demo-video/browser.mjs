import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "@playwright/test";

const here = path.dirname(fileURLToPath(import.meta.url));
export const config = JSON.parse(
  readFileSync(path.join(here, "config.json"), "utf8"),
);
export const outDir = path.join(here, "out");
const profile = path.join(here, ".profile");
// The store build (1.4.0, from main), copied here so this checkout's older
// extension source does not decide what the promo shows.
const extension = path.join(here, "extension");

/**
 * Chromium with the built extension and a persistent Discord login.
 *
 * Takes run headless with a real 2x device scale (`--force-device-scale-factor`),
 * the only way to get 4K frames on a 1080p screen: an emulated scale is
 * dropped by both screencast and screenshots, and a headed window is clamped
 * to the monitor. Login stays headed, since a person has to type into it.
 */
export async function launch({ headless = false } = {}) {
  const { width, height } = config.viewport;
  const scale = config.scale ?? 1;
  const context = await chromium.launchPersistentContext(profile, {
    channel: "chromium",
    headless,
    viewport: headless ? null : { width, height },
    colorScheme: "dark",
    // Headless Chromium names itself in the user agent; look like the real thing.
    userAgent: headless ? USER_AGENT : undefined,
    ignoreDefaultArgs: ["--enable-automation"],
    args: [
      `--disable-extensions-except=${extension}`,
      `--load-extension=${extension}`,
      // Headless puts no browser chrome around the page, but still reserves
      // a little; the size is tuned so the page itself is exactly width x height.
      headless
        ? `--window-size=${width + WINDOW_EXTRA.width},${height + WINDOW_EXTRA.height}`
        : `--window-size=${width + 16},${height + 140}`,
      // Headless renders in software unless told otherwise, which manages
      // ~8fps at 4K; on the GPU it is ~30.
      ...(headless
        ? [
            `--force-device-scale-factor=${scale}`,
            "--use-angle=d3d11",
            "--enable-gpu",
          ]
        : []),
      "--window-position=0,0",
      "--disable-blink-features=AutomationControlled",
      "--hide-crash-restore-bubble",
    ],
  });
  const worker =
    context.serviceWorkers()[0] ??
    (await context.waitForEvent("serviceworker"));
  return { context, worker };
}

const USER_AGENT =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/151.0.0.0 Safari/537.36";
const WINDOW_EXTRA = { width: 16, height: 95 };
