// Optional browser integration check. See README.md for the isolated Playwright installation.
import { chromium } from "../../dist/release-tools/node_modules/playwright/index.mjs";
import { resolve } from "node:path";
import assert from "node:assert/strict";
import fs from "node:fs";

const path = resolve("dist/chrome");
const ctx = await chromium.launchPersistentContext("", {
  channel: "chromium",
  headless: true,
  args: ["--disable-extensions-except=" + path, "--load-extension=" + path],
});
try {
  const worker =
    ctx.serviceWorkers()[0] ?? (await ctx.waitForEvent("serviceworker", { timeout: 10000 }));
  const page = await ctx.newPage();
  for (const repo of ["pyflow", "cog"]) {
    await page.goto(new URL("audit.html", worker.url()).href);
    await page.setInputFiles("#folder", resolve("dist/audit-repos/" + repo));
    await page.waitForSelector("#results details");
    const { items } = JSON.parse(fs.readFileSync("eval/artifacts/" + repo + "-paths.json"));
    const actual = await page.locator("#results details").allTextContents();
    const expected = items.map(({ exists, line, path, suggestions }) => {
      const title = (exists ? "Found" : "Missing") + " · L" + line + " · " + path;
      if (!exists && !suggestions.length) return title + "No close match.";
      return title + suggestions.map((s) => "Candidate → " + s).join("");
    });
    assert.deepEqual(actual.sort(), expected.sort());
    console.log(repo, actual.length, "references agree with GitHub CLI output");
  }
} finally {
  await ctx.close();
}
