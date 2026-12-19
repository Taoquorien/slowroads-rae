#!/usr/bin/env node
// Read the shader uniform values the original game uploads at runtime.
// The page is the unmodified offline snapshot; this only observes WebGL calls.
import { createRequire } from "node:module";
const require = createRequire(import.meta.url);
const { chromium } = require(process.env.PLAYWRIGHT_CORE ?? "playwright-core");

const WATCH = [
  /sky/i, /horizon/i, /fog/i, /sun/i, /cloud/i, /light/i,
  /topColor/, /groundColor/, /water/i, /toneMappingExposure/,
  /ambient/i, /hemi/i, /exposure/i, /color/i, /direction/i, /^viewMatrix$/, /cameraPosition/,
];

const browser = await chromium.launch({
  headless: true,
  channel: "chrome",
  args: ["--use-angle=metal", "--ignore-gpu-blocklist", "--enable-gpu"],
});
const context = await browser.newContext({ viewport: { width: 1280, height: 720 } });
await context.addInitScript((watchSources) => {
  const watch = watchSources.map((s) => new RegExp(s));
  window.__uniforms = Object.create(null);
  window.__clearColor = null;
  for (const Kind of [window.WebGLRenderingContext, window.WebGL2RenderingContext]) {
    if (!Kind) continue;
    const proto = Kind.prototype;
    const locName = new WeakMap();
    const getLoc = proto.getUniformLocation;
    proto.getUniformLocation = function (program, name) {
      const loc = getLoc.call(this, program, name);
      if (loc) locName.set(loc, name);
      return loc;
    };
    const record = (name, value) => {
      if (!watch.some((r) => r.test(name))) return;
      window.__uniforms[name] = value;
    };
    for (const [fn, arity] of [["uniform1f", 1], ["uniform1i", 1], ["uniform2f", 2], ["uniform3f", 3], ["uniform4f", 4]]) {
      const orig = proto[fn];
      if (!orig) continue;
      proto[fn] = function (loc, ...args) {
        const name = locName.get(loc);
        if (name) record(name, args.slice(0, arity));
        return orig.call(this, loc, ...args);
      };
    }
    const mat4 = proto.uniformMatrix4fv;
    if (mat4) proto.uniformMatrix4fv = function (loc, transpose, value) {
      const name = locName.get(loc);
      if (name && /viewMatrix/.test(name)) window.__uniforms[name] = Array.from(value);
      return mat4.call(this, loc, transpose, value);
    };
    for (const fn of ["uniform1fv", "uniform2fv", "uniform3fv", "uniform4fv"]) {
      const orig = proto[fn];
      if (!orig) continue;
      proto[fn] = function (loc, value, ...rest) {
        const name = locName.get(loc);
        if (name) record(name, Array.from(value).slice(0, 4));
        return orig.call(this, loc, value, ...rest);
      };
    }
    const clear = proto.clearColor;
    proto.clearColor = function (r, g, b, a) {
      window.__clearColor = [r, g, b, a];
      return clear.call(this, r, g, b, a);
    };
  }
}, WATCH.map((r) => r.source));

const page = await context.newPage();
const errors = [];
page.on("console", (m) => { if (m.type() === "error") errors.push(m.text()); });
page.on("pageerror", (e) => errors.push(String(e)));
await page.goto("http://127.0.0.1:8765/#A2-132432@0.01", { waitUntil: "domcontentloaded", timeout: 60000 });
await page.waitForTimeout(3500);
const begin = page.getByText("begin", { exact: true }).first();
if (await begin.count()) await begin.click({ timeout: 5000 }).catch(() => {});
await page.waitForTimeout(5000);
const data = await page.evaluate(() => ({ uniforms: window.__uniforms, clearColor: window.__clearColor }));
const sky = Object.fromEntries(Object.entries(data.uniforms).filter(([k]) => /sky|horizon|sun|cloud|fog/i.test(k)));
console.log(JSON.stringify({ clearColor: data.clearColor, sky, all: data.uniforms, errors }, null, 2));
await browser.close();
