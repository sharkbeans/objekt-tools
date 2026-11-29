// Dev aid: open the channel and the panel, save screenshots and a few DOM
// facts, so selectors and blur rules can be checked without recording.
import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { config, launch, outDir } from "./browser.mjs";

const shots = path.join(outDir, "explore");
mkdirSync(shots, { recursive: true });
const { context, worker } = await launch();
const page = context.pages()[0] ?? (await context.newPage());
await page.goto(config.channelUrl);
await page.waitForSelector('[data-list-id="chat-messages"]', {
  timeout: 60_000,
});
await page.waitForTimeout(3000);
await page.screenshot({ path: path.join(shots, "1-channel.png") });

const facts = await page.evaluate(() => {
  const pick = (sel) =>
    [...document.querySelectorAll(sel)].slice(0, 5).map((el) => ({
      cls: el.className?.toString().slice(0, 160),
      label: el.getAttribute("aria-label"),
      rect: el.getBoundingClientRect().toJSON(),
    }));
  return {
    userArea: pick('section[aria-label="User area"], [class*="panels_"]'),
    avatars: pick('[class*="panels_"] [class*="avatar"]'),
    search: pick('[role="combobox"]'),
    theme: document.documentElement.className,
  };
});
writeFileSync(path.join(shots, "facts.json"), JSON.stringify(facts, null, 2));

await worker.evaluate(async () => {
  const [tab] = await chrome.tabs.query({ url: "https://discord.com/*" });
  await chrome.tabs.sendMessage(tab.id, { type: "open-panel" });
});
await page.waitForTimeout(2500);
await page.screenshot({ path: path.join(shots, "2-panel.png") });
const panel = page.frames().find((f) => f.url().includes("panel.html"));
console.log("panel frame:", panel?.url());
if (panel) {
  const views = await panel.evaluate(() =>
    ["consent", "main", "settings"].map((id) => [
      id,
      !document.getElementById(id).hidden,
    ]),
  );
  console.log("views:", JSON.stringify(views));
}
console.log(JSON.stringify(facts, null, 2));
await context.close();
