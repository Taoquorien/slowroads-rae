#!/usr/bin/env node
// Drive the reconstruction in the already-running CDP browser and record evidence.
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const { chromium } = require(process.env.PLAYWRIGHT_CORE ?? "playwright-core");

const OUT_DIR = path.resolve("validation");
fs.mkdirSync(path.join(OUT_DIR, "screenshots"), { recursive: true });
fs.mkdirSync(path.join(OUT_DIR, "test-results"), { recursive: true });

const browser = await chromium.launch({
  headless: true,
  channel: "chrome",
  args: ["--use-angle=metal", "--ignore-gpu-blocklist", "--enable-gpu"],
});
console.log("browser launched");
const context = await browser.newContext({ viewport: { width: 1280, height: 720 } });
const page = await context.newPage();
console.log("page created");

const consoleErrors = [];
const pageErrors = [];
page.on("console", (msg) => {
  if (msg.type() === "error") consoleErrors.push(msg.text());
});
page.on("pageerror", (error) => pageErrors.push(String(error)));

const result = { url: "http://127.0.0.1:5173", startedAt: new Date().toISOString() };
try {
  await page.goto("http://127.0.0.1:5173/", { waitUntil: "load", timeout: 30000 });
  await page.waitForFunction(() => window.__SLOWROADS__ !== undefined, null, { timeout: 30000 });
  const t0 = Date.now();
  await page.waitForFunction(() => {
    const el = document.querySelector(".loading");
    return el instanceof HTMLElement && el.classList.contains("hidden");
  }, null, { timeout: 60000 });
  result.loadMs = Date.now() - t0;
  await page.waitForTimeout(2500);
  await page.screenshot({ path: path.join(OUT_DIR, "screenshots", "reconstruction-idle.png") });

  const readState = () => page.evaluate(() => {
    const app = window.__SLOWROADS__?.app;
    if (!app) return null;
    return {
      speed: app.vehicle.speed,
      speedKmh: app.vehicle.speedKmh,
      position: app.vehicle.position.toArray(),
      heading: app.vehicle.heading,
      onRoad: app.vehicle.onRoad,
      roadDistance: app.vehicle.roadDistance,
      roadIndex: app.vehicle.roadIndex,
      fineNodes: app.road.fineNodes.length,
      midNodes: app.road.midNodes.length,
      chunks: app.world.loadedCount,
      buildings: app.world.builtCount,
      drawCalls: app.renderer.info.render.calls,
      triangles: app.renderer.info.render.triangles,
      camera: app.camera.position.toArray(),
      canvas: [app.renderer.domElement.width, app.renderer.domElement.height],
      hudSpeed: document.querySelector(".hud-speed b")?.textContent ?? null,
    };
  });

  result.idle = await readState();

  await page.keyboard.down("KeyW");
  await page.waitForTimeout(3500);
  result.driving = await readState();
  await page.screenshot({ path: path.join(OUT_DIR, "screenshots", "reconstruction-driving.png") });
  await page.keyboard.up("KeyW");

  await page.keyboard.down("KeyA");
  await page.keyboard.down("KeyW");
  await page.waitForTimeout(1800);
  result.turning = await readState();
  await page.keyboard.up("KeyA");
  await page.keyboard.up("KeyW");
  await page.screenshot({ path: path.join(OUT_DIR, "screenshots", "reconstruction-turning.png") });

  const fps = await page.evaluate(() => new Promise((resolve) => {
    let frames = 0;
    const start = performance.now();
    const tick = () => {
      frames++;
      if (performance.now() - start < 1500) requestAnimationFrame(tick);
      else resolve((frames * 1000) / (performance.now() - start));
    };
    requestAnimationFrame(tick);
  }));
  result.measuredFps = fps;
  result.consoleErrors = consoleErrors;
  result.pageErrors = pageErrors;
  result.webgl = await page.evaluate(() => {
    const canvas = document.querySelector("canvas");
    const gl = canvas?.getContext("webgl2");
    if (!gl) return null;
    const info = gl.getExtension("WEBGL_debug_renderer_info");
    return info ? gl.getParameter(info.UNMASKED_RENDERER_WEBGL) : "unknown";
  });
} catch (error) {
  result.error = String(error);
  result.consoleErrors = consoleErrors;
  result.pageErrors = pageErrors;
  try {
    await page.screenshot({ path: path.join(OUT_DIR, "screenshots", "reconstruction-failure.png") });
  } catch {
    // ignore
  }
} finally {
  await page.close();
  await browser.close();
}

fs.writeFileSync(path.join(OUT_DIR, "test-results", "reconstruction-run.json"), JSON.stringify(result, null, 2));
console.log(JSON.stringify(result, null, 2));
