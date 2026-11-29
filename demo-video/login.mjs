// One-time: log the burner Discord account into the persistent profile.
import { config, launch } from "./browser.mjs";

const { context } = await launch();
const page = context.pages()[0] ?? (await context.newPage());
await page.goto(config.channelUrl);
console.log(
  "Log in to Discord in the opened window, open the channel, then close the window.",
);
await new Promise((resolve) => context.on("close", resolve));
