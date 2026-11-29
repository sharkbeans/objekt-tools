// Drives the demo and records it.
//   node record.mjs          -> setup off camera, then a recorded take
//   node record.mjs --dry    -> the same flow, nothing saved

import { mkdirSync } from "node:fs";
import path from "node:path";
import { config, launch, outDir } from "./browser.mjs";
import { Capture, Cursor } from "./capture.mjs";

const dry = process.argv.includes("--dry");
mkdirSync(outDir, { recursive: true });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// What the camera may show of each page (16:9, CSS pixels). Discord's: the
// channel's own column, from its header down, so the server list, the channel
// list, the account and the title bar naming the server are never in frame.
// /match: its content column, without the empty margins either side.
const DISCORD_VIEW = { x: 375, y: 33, width: 1545, height: 869 };
const MATCH_VIEW = { x: 189, y: 0, width: 1547, height: 870 };
// Where the panel sits: clear of Discord's search results, which open down
// the right-hand side while a search runs.
const PANEL = { x: 720, y: 92, width: 760, height: 680 };

// The account is out of frame, but blur it anyway in case a shot drifts. The
// search box's placeholder names the server, so it just says "Search". The
// "new messages" and "viewing older messages" bars are noise in every shot;
// pressing Escape to clear them would also jump away from a linked post.
// Other people's names, lightly: the shape of a name stays, the name does
// not. Usernames (with their tags and badges) on posts and search results,
// names quoted in replies, @mentions, and the "is typing" line.
const NAME_BLUR = "blur(4px)";
const DISCORD_CSS = `
[id^="message-username-"],
[class*="repliedMessage"] [class*="username"],
[class*="typing"] strong,
[class*="mention"] { filter: ${NAME_BLUR} !important; }
[class*="newMessagesBar"], [class*="jumpToPresentBar"] { display: none !important; }
[role="combobox"][aria-label^="Search"] [data-slate-placeholder] { font-size: 0 !important; }
[role="combobox"][aria-label^="Search"] [data-slate-placeholder]::after { content: "Search"; font-size: 14px; }
[aria-label="User status and settings"] [class*="avatar"],
[aria-label="User status and settings"] [class*="nameTag"],
[aria-label="User status and settings"] [class*="panelTitleContainer"],
[aria-label="User status and settings"] [class*="panelSubtextContainer"],
[aria-label="User status and settings"] [class*="title_"],
[aria-label="User status and settings"] [class*="subtext"] { filter: blur(8px) !important; }
`;

const { context, worker } = await launch({ headless: true });
const discord = context.pages()[0] ?? (await context.newPage());
await context.addInitScript((css) => {
  if (!location.hostname.endsWith("discord.com")) return;
  const add = () => {
    const style = document.createElement("style");
    style.textContent = css;
    document.documentElement.append(style);
  };
  if (document.documentElement) add();
  else document.addEventListener("DOMContentLoaded", add);
  // The tab title is "Discord | #channel | Server", and the panel's channel
  // chip is read from it: drop the server so only the channel is named.
  setInterval(() => {
    // Discord's "Message content in this channel can be shown on web pages"
    // notice: a bar at the top of the chat column, noise in every shot.
    for (const bar of document.querySelectorAll(
      'main[class*="chatContent"] > [class*="bar_"]',
    ))
      if (bar.textContent.includes("shown on web pages"))
        bar.style.display = "none";
    const parts = document.title.split(" | ");
    if (parts.length >= 3) document.title = parts.slice(0, -1).join(" | ");
  }, 100);
}, DISCORD_CSS);
// The same names, as /match shows them on trader cards.
await context.addInitScript((css) => {
  if (location.hostname !== "objekt.my") return;
  const add = () => {
    const style = document.createElement("style");
    style.textContent = css;
    document.documentElement.append(style);
  };
  if (document.documentElement) add();
  else document.addEventListener("DOMContentLoaded", add);
}, `[data-testid="trader-result"] p.font-semibold { filter: ${NAME_BLUR} !important; }`);

async function toDiscordTab(message) {
  await worker.evaluate(async (message) => {
    const tabs = await chrome.tabs.query({ url: "https://discord.com/*" });
    const tab = tabs.sort(
      (a, b) => (b.lastAccessed ?? 0) - (a.lastAccessed ?? 0),
    )[0];
    await chrome.tabs.sendMessage(tab.id, message);
  }, message);
}

async function panelFrame(page, timeout = 15_000) {
  const end = Date.now() + timeout;
  while (Date.now() < end) {
    const frame = page.frames().find((f) => f.url().includes("panel.html"));
    if (frame) {
      await frame.waitForSelector("#main, #consent", { state: "attached" });
      return frame;
    }
    await sleep(200);
  }
  throw new Error("panel never appeared");
}

const visible = (frame, id) =>
  frame.evaluate((id) => {
    const el = document.getElementById(id);
    return !!el && !el.hidden && !el.closest("[hidden]");
  }, id);

// ---------------------------------------------------------------------------
// Off camera: consent, settings, inventory, panel placement.

await discord.goto(config.channelUrl);
await discord.waitForSelector('[data-list-id="chat-messages"]', {
  timeout: 60_000,
});
await worker.evaluate(
  async ({ nickname, pages, panel }) => {
    await chrome.storage.local.set({
      wants: "",
      removedWants: [],
      searchDelay: 0,
      searchPages: pages,
      skipRecent: false,
      nickname,
      panel: {
        ...panel,
        collapsed: false,
        open: false,
        layout: 4,
      },
    });
  },
  { nickname: config.nickname, pages: config.pagesPerCode, panel: PANEL },
);
await toDiscordTab({ type: "open-panel" });
let panel = await panelFrame(discord);
if (await visible(panel, "consent")) {
  await panel.check("#accept-capture-risk", { force: true });
  await panel.click("#accept-capture", { force: true });
}
await panel.waitForSelector("#main:not([hidden])");
// The search agreement, off camera: 1.5.0 asks for it only once Search is
// pressed, which would put the gate on camera. This is what its "I
// understand, search" button stores.
await worker.evaluate(async () => {
  const { consent } = await chrome.storage.local.get("consent");
  if (consent && !consent.automationAt)
    await chrome.storage.local.set({
      consent: { ...consent, automationAt: new Date().toISOString() },
    });
});
// Inventory, so /match knows what yiennen owns (what the Load button sends).
const owned = await panel.evaluate(
  (nickname) => chrome.runtime.sendMessage({ type: "inventory", nickname }),
  config.nickname,
);
console.log("inventory:", JSON.stringify(owned));
// Forget posts from earlier takes, so the counts on the cards are this
// search's own and appear on camera.
await panel.evaluate(() => chrome.runtime.sendMessage({ type: "clear" }));
await toDiscordTab({ type: "close-panel" });
// A clean panel: no previous run, so "Search 4 codes" is the next step.
await worker.evaluate(async () => {
  await chrome.storage.local.remove([
    "searchProgress",
    "pendingRun",
    "searchedAt",
    "lastSearchFilters",
  ]);
  await chrome.storage.local.set({ searchRunId: "demo-fresh" });
});
// And an empty /match, so it shows only what this take sends it.
{
  const cdp = await context.newCDPSession(discord);
  await cdp.send("Storage.clearDataForOrigin", {
    origin: "https://objekt.my",
    storageTypes: "local_storage,indexeddb,cache_storage,service_workers",
  });
  await cdp.detach();
}
// Reload, so the open channel is captured afresh and its posts flagged again.
await discord.reload();
await discord.waitForSelector('[data-list-id="chat-messages"]', {
  timeout: 60_000,
});
await sleep(4000);
// The panel remembers being open across the reload: closed again, so the
// take opens it on camera.
await toDiscordTab({ type: "close-panel" }).catch(() => {});
await sleep(800);
console.log(
  "panel open before take:",
  discord.frames().some((f) => f.url().includes("panel.html")),
);
await discord.screenshot({ path: path.join(outDir, "setup.png") });
// Start the take on a post the extension has flagged: the inventory loaded
// above is what marks posts that want your cards.
await discord.keyboard.press("Escape");
await sleep(1500);
// A recent flagged post, the shortest of the newest few: trade posts are long
// lists, and the shot is the badge with as much of its post as fits above it.
const badges = discord.locator("objekt-match-badge");
const pick = await badges.evaluateAll((all) => {
  let best = -1;
  let shortest = Number.POSITIVE_INFINITY;
  for (let i = all.length - 1; i >= Math.max(0, all.length - 12); i--) {
    const height = all[i].closest("li")?.getBoundingClientRect().height;
    if (height && height < shortest) {
      shortest = height;
      best = i;
    }
  }
  return best;
});
console.log("flagged posts:", await badges.count());
const flagged = pick >= 0 ? badges.nth(pick) : null;
if (flagged) {
  // Centred on the badge, not the post, which may be taller than the screen.
  await flagged.evaluate((el) => el.scrollIntoView({ block: "center" }));
  await sleep(1500);
}

// ---------------------------------------------------------------------------
// On camera. Each shot frames what its caption is about; the rest of the
// screen is context, and the camera never leaves the page's view.

/** A rect around `boxes`, padded. */
function around(all, pad = 0) {
  // Anything not on screen has no box; frame what is.
  const boxes = all.filter(Boolean);
  const x = Math.min(...boxes.map((b) => b.x)) - pad;
  const y = Math.min(...boxes.map((b) => b.y)) - pad;
  const right = Math.max(...boxes.map((b) => b.x + b.width)) + pad;
  const bottom = Math.max(...boxes.map((b) => b.y + b.height)) + pad;
  return { x, y, width: right - x, height: bottom - y };
}

const capture = new Capture(outDir);
const cursor = new Cursor(capture, { x: 1300, y: 700 });
await capture.follow(discord, DISCORD_VIEW);
if (!dry) capture.start();
await discord.mouse.move(cursor.x, cursor.y);
cursor.log();

if (flagged) {
  const badge = await flagged.boundingBox();
  const row = await flagged.evaluate((el) => {
    const { y, height } = el.closest("li").getBoundingClientRect();
    return { y, height };
  });
  // The badge, and up to 420px of the post above it: its author line if it
  // is short, otherwise the end of the list it is flagging.
  const top = Math.max(row.y - 8, badge.y - 420);
  const post = {
    x: DISCORD_VIEW.x,
    y: top,
    width: 900,
    height: badge.y + badge.height + 12 - top,
  };
  capture.scene("flagged", {
    caption: "Posts that want your cards get flagged",
    focus: post,
    zoom: 1.7,
  });
  await cursor.moveTo(discord, badge.x + badge.width + 60, badge.y + 8, 1000);
  await cursor.rest(1300);
} else {
  capture.scene("channel", { caption: "Your Discord trade channel" });
  await cursor.rest(1800);
}

capture.scene("open", { caption: "Open Objekt Match right inside Discord" });
await cursor.moveTo(discord, PANEL.x + 200, PANEL.y + 300, 700);
await toDiscordTab({ type: "open-panel" });
panel = await panelFrame(discord);
await panel.waitForSelector("#main:not([hidden])");
await sleep(1200);
const wantsBox = await panel.locator("#wants").boundingBox();
// The panel is where setup put it (`PANEL`); its contents sit in a closed
// shadow root, so that is the one measurement of the whole window there is.
const panelRect = { ...PANEL };

// The want box and the row of cards that appears under it. Pasted, as a want
// list usually is: typed, the box warns "nothing recognised" until the first
// code is complete.
capture.scene("type", {
  caption: "Paste the cards you're hunting for",
  focus: {
    ...panelRect,
    height: wantsBox.y + wantsBox.height + 180 - panelRect.y,
  },
  zoom: 2,
});
await cursor.moveToBox(discord, wantsBox, 700);
await cursor.click(discord);
await sleep(350);
await panel.fill("#wants", config.wants);
await panel
  .waitForFunction(
    () =>
      document.querySelectorAll("#tiles .tile img:not([hidden])").length >= 5,
    null,
    { timeout: 20_000 },
  )
  .catch(() => {});
await cursor.rest(1100);

capture.scene("search", {
  caption: "It searches Discord for every card",
  focus: panelRect,
  zoom: 1.6,
});
await cursor.moveToBox(
  discord,
  await panel.locator("#run-search").boundingBox(),
  700,
);
await cursor.click(discord);
await sleep(700);
// Wide: the panel working through the cards beside Discord's own search box
// and results, which is what it is driving.
capture.scene("searching", {
  caption: "It searches Discord for every card",
  focus: {
    x: PANEL.x - 20,
    y: DISCORD_VIEW.y,
    width: 1920 - PANEL.x + 20,
    height: 660,
  },
  zoom: 1.6,
});
await cursor.moveTo(discord, 1700, 600, 900);
await cursor.rest(1600);
capture.scene("search-rest", { cut: true });
// Open in match is always offered now, so the run is over when its Stop
// button goes away.
await panel.waitForSelector("#stop-search", {
  state: "hidden",
  timeout: 900_000,
});
await sleep(900);

// Measured now: the cards and the summary only have a size once they exist.
const tilesBox = await panel.locator("#tiles").boundingBox();
const statusBox = await panel.locator("#status").boundingBox();
capture.scene("results", {
  caption: "Every card counted from real posts",
  focus: around([{ ...tilesBox, height: 150 }, statusBox], 12),
  zoom: 2,
});
// Beside the cards, not on one: a hovered card shows its remove button.
await cursor.moveTo(
  discord,
  tilesBox.x + tilesBox.width - 80,
  tilesBox.y + 90,
  700,
);
await cursor.rest(1000);

const openBox = await panel.locator("#open-match").boundingBox();
// The button row only shows once there is something to search for.
const actionsBox = await panel.locator("#actions").boundingBox();
capture.scene("open-match", {
  caption: "Send them to objekt.my/match",
  focus: around([statusBox, actionsBox], 16),
  zoom: 1.8,
});
await cursor.moveToBox(discord, openBox, 700);
const matchPromise = context.waitForEvent("page");
await cursor.click(discord);
await sleep(300);
capture.scene("loading", { cut: true });
const match = await matchPromise;
await match.waitForLoadState("domcontentloaded");
await match.waitForSelector('[data-testid="trader-result"]', {
  timeout: 60_000,
});
await sleep(1500);
const mine = await match
  .locator('section[aria-label="My objekts"]')
  .boundingBox();
const theirs = await match
  .locator('section[aria-label="Their objekts"]')
  .boundingBox();
// The searched card with the most traders behind it: tried off camera, one
// at a time, reading the "N matches found" pill each one brings up.
const pill = match.getByRole("button", { name: /match(es)? found/ });
const searched = match.locator('button[aria-label^="Their SeoYeon DD10"]');
let best = 0;
let bestCount = -1;
for (let i = 0; i < Math.min(5, await searched.count()); i++) {
  await searched.nth(i).click();
  await sleep(700);
  const label =
    (await pill
      .first()
      .innerText()
      .catch(() => "")) || "";
  const count = Number(label.match(/(\d+) match/)?.[1] ?? 0);
  console.log(
    "card",
    i,
    await searched.nth(i).getAttribute("aria-label"),
    count,
  );
  if (count > bestCount) {
    bestCount = count;
    best = i;
  }
  await searched.nth(i).click();
  await sleep(500);
}
await match.evaluate(() => window.scrollTo(0, 0));
await sleep(500);
const theirPick = searched.nth(best);
const theirTop = await theirPick.boundingBox();
await capture.follow(match, MATCH_VIEW);
await match.mouse.move(cursor.x, cursor.y);
await sleep(400);

capture.scene("match", { caption: "Checked against your Cosmo collection" });
await cursor.moveTo(match, 700, 650, 800);
await cursor.rest(700);

// "Their objekts" from its heading down to the SoHyun cards.
capture.scene("wants", {
  caption: "Pick a card you're after",
  focus: { ...theirs, height: theirTop.y + theirTop.height + 16 - theirs.y },
  zoom: 1.9,
});
await cursor.moveToBox(match, await theirPick.boundingBox(), 800);
await cursor.rest(400);
await cursor.click(match);
await sleep(1300);

// Picking a card brings up a pill at the bottom of the page: "N matches
// found", which scrolls down to the traders.
await pill.first().waitFor({ timeout: 10_000 });
const summaryBox = await pill.first().boundingBox();
// Both sides now: the pick on the right, your cards they want on the left.
capture.scene("offer", {
  caption: "...and see which of your cards they'd take",
  focus: around(
    [
      { ...mine, height: 420 },
      { ...theirs, height: 420 },
    ],
    8,
  ),
  zoom: 1.4,
});
await cursor.moveTo(match, mine.x + 200, mine.y + 300, 800);
await cursor.rest(1500);

capture.scene("to-traders", { caption: "One click to the right trader" });
await cursor.moveToBox(match, summaryBox, 700);
await cursor.click(match);
await sleep(1600);
capture.hold();
const traders = match.locator('[data-testid="trader-result"]');
let trader = traders.first();
for (let i = 0; i < Math.min(12, await traders.count()); i++) {
  const name = (await traders.nth(i).locator("p").first().innerText()).trim();
  const linked = await traders
    .nth(i)
    .locator('a[title="Open this post in Discord"]')
    .count();
  if (name.length > 2 && linked) {
    trader = traders.nth(i);
    break;
  }
}
const traderBox = await trader.boundingBox();
// The card is as wide as the page, so the shot is the whole view: the
// trader, what they want from you, what you could get, and the jump.
capture.scene("trader", { caption: "One click to the right trader" });
// The whole card inside the view, not just somewhere on the page.
if (
  traderBox.y < 70 ||
  traderBox.y + traderBox.height > MATCH_VIEW.height - 10
) {
  await trader.evaluate((el) =>
    el.scrollIntoView({ block: "center", behavior: "smooth" }),
  );
  await sleep(900);
}
const jump = trader.locator('a[title="Open this post in Discord"]').first();
const jumpBox = await jump.boundingBox();
const href = await jump.getAttribute("href");
await cursor.rest(500);
await cursor.moveToBox(match, jumpBox, 900);
await cursor.rest(300);
const [, channelId, messageId] = href.match(/\/(\d+)\/(\d+)$/);
const discordPromise = context.waitForEvent("page", {
  predicate: (page) =>
    page.url().includes(messageId) || page.url() === "about:blank",
});
await cursor.click(match);
await sleep(250);
capture.scene("loading-discord", { cut: true });
const back = await discordPromise;
// Headless, the new tab counts as hidden until brought to the front, and a
// hidden Discord never scrolls to an older post it was linked to.
await back.bringToFront();
await back.waitForURL(`**/${messageId}`, { timeout: 30_000 }).catch(() => {});
// The row itself: other elements share the message id as a suffix
// (its body, its author, replies quoting it), and not all of them show.
const message = back.locator(`[id="chat-messages-${channelId}-${messageId}"]`);
await message.waitFor({ timeout: 60_000 }).catch(async (error) => {
  await back.screenshot({ path: path.join(outDir, "jump-failed.png") });
  console.log("jump tab:", back.url());
  throw error;
});
await sleep(1200);
// The new tab restores the panel; close it so the post is in clear view.
await toDiscordTab({ type: "close-panel" }).catch(() => {});
await sleep(500);
await capture.follow(back, DISCORD_VIEW);
await back.mouse.move(cursor.x, cursor.y);
const messageBox = await message.boundingBox();
capture.scene("message", {
  caption: "Straight back to their post",
  focus: {
    x: DISCORD_VIEW.x,
    y: messageBox.y - 12,
    width: 900,
    height: Math.min(messageBox.height, 480) + 24,
  },
  zoom: 1.6,
});
await cursor.moveTo(back, messageBox.x + 320, messageBox.y + 70, 900);
await cursor.rest(1700);

const timeline = await capture.stop();
console.log(
  `frames: ${timeline.frames.length}, ${(timeline.duration / 1000).toFixed(1)}s`,
);
console.log(
  capture.scenes
    .map((s) => `${s.name} ${((s.t1 - s.t0) / 1000).toFixed(1)}s`)
    .join(", "),
);
await context.close();
