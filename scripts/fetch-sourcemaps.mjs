#!/usr/bin/env node
// Capture live JS bundles and probe source maps through the browser's own
// Cloudflare-cleared session. Downloads are written to a fresh evidence dir and
// are never executed.
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { createRequire } from "module";

const require = createRequire(import.meta.url);
const { chromium } = require(process.env.PLAYWRIGHT_CORE ?? "playwright-core");

const ROOT = path.resolve(process.env.SLOWROADS_ORIGINALS || "../slowroads-rae-originals", "reverse-engineering/original/live-capture");
const MAPS = path.join(ROOT, "sourcemaps");
const JS = path.join(ROOT, "js");
fs.mkdirSync(MAPS, { recursive: true });
fs.mkdirSync(JS, { recursive: true });

const CDP = process.env.CDP_ENDPOINT || "http://127.0.0.1:9333";
const browser = await chromium.connectOverCDP(CDP);
const context = browser.contexts()[0];
const page = context.pages().find((p) => p.url().includes("slowroads.io")) || context.pages()[0];
await page.waitForTimeout(2000);

const diagnostics = await page.evaluate(() => ({
  url: location.href,
  title: document.title,
  bodyText: (document.body?.innerText || "").slice(0, 200),
  resourceCount: performance.getEntriesByType("resource").length,
  scriptTags: [...document.scripts].map((s) => s.src).filter(Boolean).slice(0, 10),
}));
console.log("PAGE", JSON.stringify(diagnostics));

const jsUrls = await page.evaluate(() =>
  [...new Set(performance.getEntriesByType("resource").map((e) => e.name))].filter(
    (u) => u.includes("/_app/immutable/") && u.endsWith(".js"),
  ),
);
const mapUrls = jsUrls.map((u) => u + ".map");
const manifest = { capturedAt: new Date().toISOString(), js: [], maps: [] };

for (const url of jsUrls) {
  const rel = url.replace("https://slowroads.io/_app/immutable/", "");
  const out = path.join(JS, rel);
  fs.mkdirSync(path.dirname(out), { recursive: true });
  try {
    const res = await context.request.get(url, { timeout: 60000 });
    const body = await res.body();
    fs.writeFileSync(out, body);
    manifest.js.push({
      url,
      status: res.status(),
      bytes: body.length,
      sha256: crypto.createHash("sha256").update(body).digest("hex"),
      path: path.relative(ROOT, out),
    });
  } catch (e) {
    manifest.js.push({ url, error: String(e) });
  }
}

for (const url of mapUrls) {
  const rel = url.replace("https://slowroads.io/_app/immutable/", "");
  const out = path.join(MAPS, rel);
  fs.mkdirSync(path.dirname(out), { recursive: true });
  try {
    const res = await context.request.get(url, { timeout: 120000 });
    const body = await res.body();
    const entry = { url, status: res.status(), bytes: body.length, contentType: res.headers()["content-type"] };
    if (res.status() === 200) {
      fs.writeFileSync(out, body);
      entry.path = path.relative(ROOT, out);
      entry.sha256 = crypto.createHash("sha256").update(body).digest("hex");
      try {
        const map = JSON.parse(body.toString("utf8"));
        entry.maps = {
          version: map.version,
          file: map.file,
          sourceRoot: map.sourceRoot ?? null,
          sources: map.sources?.length ?? 0,
          sourcesContent: map.sourcesContent?.filter((s) => typeof s === "string").length ?? 0,
          names: map.names?.length ?? 0,
          sampleSources: (map.sources ?? []).slice(0, 12),
        };
      } catch (e) {
        entry.parseError = String(e);
      }
    } else {
      entry.preview = body.toString("utf8").slice(0, 120);
    }
    manifest.maps.push(entry);
  } catch (e) {
    manifest.maps.push({ url, error: String(e) });
  }
}

fs.writeFileSync(path.join(ROOT, "capture-manifest.json"), JSON.stringify(manifest, null, 2));
console.log(
  JSON.stringify(
    {
      js: manifest.js.length,
      jsOk: manifest.js.filter((j) => j.status === 200).length,
      maps: manifest.maps.length,
      mapsOk: manifest.maps.filter((m) => m.status === 200).length,
      mapsWithContent: manifest.maps.filter((m) => m.maps?.sourcesContent > 0).length,
      samples: manifest.maps.slice(0, 4).map((m) => ({ status: m.status, bytes: m.bytes, meta: m.maps })),
    },
    null,
    2,
  ),
);
// Keep the live browser session open for follow-up probes.

