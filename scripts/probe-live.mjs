#!/usr/bin/env node
// Phase 1 runtime probe: open the live game, click Begin, capture observable state.
// Read-only against the target: no monkey-patching of game logic.
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "module";

const require = createRequire(import.meta.url);
const { chromium } = require(process.env.PLAYWRIGHT_CORE ?? "playwright-core");

const CDP = process.env.CDP_ENDPOINT || "http://127.0.0.1:9333";
const URL = "https://slowroads.io/#A2-132432@0.01";
const OUT = path.resolve("validation");
const SHOTS = path.join(OUT, "screenshots");
fs.mkdirSync(SHOTS, { recursive: true });

const evidence = {
  capturedAt: new Date().toISOString(),
  url: URL,
  console: [],
  pageErrors: [],
  httpErrors: [],
  requests: [],
  stages: {},
};

const browser = await chromium.connectOverCDP(CDP);
const context = browser.contexts()[0] || (await browser.newContext());
const page = context.pages()[0] || (await context.newPage());

page.on("console", (m) => {
  if (evidence.console.length < 200) evidence.console.push({ type: m.type(), text: m.text() });
});
page.on("pageerror", (e) => evidence.pageErrors.push(String(e.message || e)));
page.on("requestfailed", (r) => {
  evidence.httpErrors.push({ kind: "requestfailed", url: r.url(), reason: r.failure()?.errorText });
});
page.on("response", (r) => {
  if (r.status() >= 400) evidence.httpErrors.push({ kind: "http", status: r.status(), url: r.url() });
});
page.on("request", (r) => {
  const u = r.url();
  if (evidence.requests.length < 500 && !u.startsWith("data:") && !u.startsWith("blob:")) {
    evidence.requests.push({ method: r.method(), url: u, type: r.resourceType() });
  }
});

async function snapshot(label) {
  const state = await page.evaluate(() => {
    const canvases = [...document.querySelectorAll("canvas")].map((c) => ({
      width: c.width,
      height: c.height,
      clientWidth: c.clientWidth,
      clientHeight: c.clientHeight,
    }));
    let renderer = null;
    const c = document.querySelector("canvas");
    if (c) {
      try {
        const gl = c.getContext("webgl2") || c.getContext("webgl");
        if (gl) {
          const ext = gl.getExtension("WEBGL_debug_renderer_info");
          renderer = {
            vendor: ext ? gl.getParameter(ext.UNMASKED_VENDOR_WEBGL) : gl.getParameter(gl.VENDOR),
            renderer: ext ? gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER),
            version: gl.getParameter(gl.VERSION),
            maxTexture: gl.getParameter(gl.MAX_TEXTURE_SIZE),
          };
        }
      } catch (e) {
        renderer = { error: String(e) };
      }
    }
    const clickable = [...document.querySelectorAll("button, a, [role=button], input")].map((el) => ({
      tag: el.tagName,
      role: el.getAttribute("role"),
      text: (el.textContent || el.value || "").trim().slice(0, 80),
      cls: el.className && String(el.className).slice(0, 120),
      id: el.id || null,
    }));
    const resources = performance.getEntriesByType("resource").map((e) => ({
      name: e.name,
      type: e.initiatorType,
      transferSize: e.transferSize,
      duration: Math.round(e.duration),
    }));
    const globals = Object.keys(window).filter((k) =>
      /^(THREE|__THREE|game|Game|app|App|world|World|scene|Scene|slow|Slow|settings|Settings)/.test(k),
    );
    return {
      href: location.href,
      title: document.title,
      canvases,
      renderer,
      clickable,
      bodyText: (document.body?.innerText || "").slice(0, 3000),
      promptMain: !!document.querySelector(".prompt-main"),
      hud: !!document.querySelector(".hud, #hud, [class*=hud]"),
      three: typeof window.THREE !== "undefined" || typeof window.__THREE__ !== "undefined",
      globals,
      localStorageKeys: Object.keys(localStorage),
      sessionStorageKeys: Object.keys(sessionStorage),
      resourceCount: resources.length,
      resources: resources.slice(-120),
      memory: performance.memory
        ? { usedJSHeapSize: performance.memory.usedJSHeapSize, totalJSHeapSize: performance.memory.totalJSHeapSize }
        : null,
      devicePixelRatio,
      visibility: document.visibilityState,
    };
  });
  evidence.stages[label] = state;
  await page.screenshot({ path: path.join(SHOTS, `live-${label}.png`), fullPage: false });
  return state;
}

await page.goto(URL, { waitUntil: "domcontentloaded", timeout: 90000 });
await page.waitForTimeout(5000);
await snapshot("splash");

// Click Begin (button or any clickable whose trimmed text is exactly "begin").
let clicked = false;
const begin = page.getByText("begin", { exact: true }).first();
if ((await begin.count()) > 0) {
  try {
    await begin.click({ timeout: 5000 });
    clicked = true;
  } catch {}
}
if (!clicked) {
  clicked = await page.evaluate(() => {
    const candidates = [...document.querySelectorAll("button, a, [role=button], div, span")];
    const el = candidates.find((e) => (e.textContent || "").trim().toLowerCase() === "begin");
    if (!el) return false;
    el.click();
    return true;
  });
}
evidence.beginClicked = clicked;

// Wait for the tutorial prompt to appear and clear, then let terrain tiles stream in.
try {
  await page.waitForSelector(".prompt-main", { state: "attached", timeout: 30000 });
  evidence.tutorialPromptSeen = true;
  await page.waitForSelector(".prompt-main", { state: "detached", timeout: 30000 });
} catch {
  evidence.tutorialPromptSeen = false;
}
await page.waitForTimeout(6000);
await snapshot("driving");

// Let the world stream for a few more seconds and sample again to see chunk growth.
await page.waitForTimeout(5000);
await snapshot("driving-late");

evidence.summary = {
  beginClicked: evidence.beginClicked,
  tutorialPromptSeen: evidence.tutorialPromptSeen,
  consoleErrors: evidence.console.filter((c) => c.type === "error").length,
  pageErrors: evidence.pageErrors.length,
  httpErrors: evidence.httpErrors.length,
  requests: evidence.requests.length,
  resources: evidence.stages["driving-late"]?.resourceCount ?? null,
  globals: evidence.stages["driving-late"]?.globals ?? [],
};

fs.writeFileSync(path.join(OUT, "test-results", "live-runtime.json"), JSON.stringify(evidence, null, 2));
console.log(JSON.stringify(evidence.summary, null, 2));
await browser.close();
