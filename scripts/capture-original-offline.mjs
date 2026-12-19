#!/usr/bin/env node
// Capture reference frames from the offline copy of the original game.
// This target is the unmodified site snapshot; no game logic is patched.
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const { chromium } = require(process.env.PLAYWRIGHT_CORE ?? "playwright-core");

const OUT = path.resolve("validation");
const SHOTS = path.join(OUT, "screenshots");
fs.mkdirSync(SHOTS, { recursive: true });
fs.mkdirSync(path.join(OUT, "test-results"), { recursive: true });

const browser = await chromium.launch({
  headless: true,
  channel: "chrome",
  args: ["--use-angle=metal", "--ignore-gpu-blocklist", "--enable-gpu"],
});
const context = await browser.newContext({ viewport: { width: 1280, height: 720 } });
await context.addInitScript(() => {
  localStorage.setItem("skip-controls", "true");
});
const page = await context.newPage();
const consoleErrors = [];
const pageErrors = [];
page.on("console", (m) => {
  if (m.type() === "error") consoleErrors.push(m.text());
});
page.on("pageerror", (e) => pageErrors.push(String(e)));

const result = {
  url: "http://127.0.0.1:8765/#A2-132432@0.01",
  capturedAt: new Date().toISOString(),
  stages: {},
};
try {
  await page.goto(result.url, { waitUntil: "domcontentloaded", timeout: 60000 });
  await page.waitForTimeout(4000);
  await page.screenshot({ path: path.join(SHOTS, "original-splash.png") });

  const begin = page.getByText("begin", { exact: true }).first();
  if ((await begin.count()) > 0) {
    await begin.click({ timeout: 5000 });
    result.beginClicked = true;
  } else {
    result.beginClicked = await page.evaluate(() => {
      const el = [...document.querySelectorAll("button, a, [role=button], div, span")]
        .find((node) => (node.textContent || "").trim().toLowerCase() === "begin");
      el?.click();
      return Boolean(el);
    });
  }

  for (const [label, delay] of [["early", 3500], ["mid", 5000], ["late", 5000]]) {
    await page.waitForTimeout(delay);
    result.stages[label] = await page.evaluate(() => {
      const canvas = document.querySelector("canvas");
      return {
        href: location.href,
        canvas: canvas ? { width: canvas.width, height: canvas.height } : null,
        bodyText: (document.body?.innerText || "").slice(0, 1200),
        buttons: [...document.querySelectorAll("button")].map((b) => (b.textContent || "").trim().slice(0, 40)).slice(0, 20),
      };
    });
    await page.screenshot({ path: path.join(SHOTS, `original-${label}.png`) });
  }
  result.consoleErrors = consoleErrors;
  result.pageErrors = pageErrors;
} catch (error) {
  result.error = String(error);
  result.consoleErrors = consoleErrors;
  result.pageErrors = pageErrors;
} finally {
  await page.close();
  await browser.close();
}

fs.writeFileSync(path.join(OUT, "test-results", "original-offline.json"), JSON.stringify(result, null, 2));
console.log(JSON.stringify({
  beginClicked: result.beginClicked,
  stages: Object.keys(result.stages),
  consoleErrors: result.consoleErrors,
  pageErrors: result.pageErrors,
  error: result.error,
}, null, 2));
