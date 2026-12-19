// Drive curve towards the top-speed cap with boost, on any share code.
// Original offline copy: CDP DOMStorage, keyboard input, screenshots and DOM reads only
// (no page script evaluation). Port: init script.
// node scripts/validate-drive-styles.mjs <orig|port> <hash> <outPrefix> [holdMs] [coastMs]
// Sequence: G, G (autodrive mode FULL -> SPEED -> STEER), F (autodrive on), then
// ShiftLeft + W held for holdMs, then coast. The HUD speed and distance readouts
// are sampled about every 250 ms; a screenshot is taken at the end.
import { createRequire } from "node:module";
import os from "node:os";
const require = createRequire(import.meta.url);
const { chromium } = require(process.env.PLAYWRIGHT_CORE ?? "playwright-core");
const [side = "port", hash = "#A2-a@0", prefix = os.tmpdir() + "/drive", holdArg = "20000", coastArg = "3000"] = process.argv.slice(2);
if (!["orig", "port"].includes(side)) throw new Error("side must be orig or port");
const base = side === "orig" ? "http://127.0.0.1:8791" : "http://127.0.0.1:5173";
const graphics = { viewDistance: 1, detail: 1 };
const browser = await chromium.launch({
  channel: "chrome",
  headless: true,
  args: ["--autoplay-policy=no-user-gesture-required"],
});
const context = await browser.newContext({ viewport: { width: 1280, height: 720 } });
const page = await context.newPage();
const logs = [];
page.on("pageerror", (e) => logs.push("PAGEERROR: " + String(e.stack || e).slice(0, 400)));
page.on("console", (m) => { if (m.type() === "error") logs.push("error: " + m.text().slice(0, 200)); });
if (side === "orig") {
  const cdp = await context.newCDPSession(page);
  const storageId = { securityOrigin: base, isLocalStorage: true };
  await page.goto(base + "/favicon.svg", { waitUntil: "load", timeout: 60000 });
  await cdp.send("DOMStorage.setDOMStorageItem", { storageId, key: "settings_Graphics", value: JSON.stringify(graphics) });
  await cdp.send("DOMStorage.setDOMStorageItem", { storageId, key: "settings_Vehicle", value: JSON.stringify({ type: 0 }) });
} else {
  await context.addInitScript(({ graphics }) => {
    localStorage.setItem("settings_Graphics", JSON.stringify(graphics));
    localStorage.setItem("settings_Vehicle", JSON.stringify({ type: 0 }));
  }, { graphics });
}
const url = side === "orig" ? `${base}/${hash}` : `${base}/index.html?viewDistance=1&detail=1${hash}`;
await page.goto(url, { waitUntil: "load", timeout: 60000 });
await page.waitForTimeout(side === "orig" ? 2000 : 1200);
if (await page.$("#splash-begin")) await page.locator("#splash-begin").click();
if (side === "orig") await page.waitForSelector("#ui-settings-bar", { timeout: 300000 });
else await page.waitForFunction(() => window.__SLOWROADS__?.app?.isLoaded === true, null, { timeout: 120000 });
await page.waitForTimeout(9000);

const speedEl = page.locator(".stat.speed .stat-value");
const distEl = page.locator(".stat.distance .stat-value");
const labelEl = page.locator(".dash-autodrive-text");
const read = async () => {
  const t = Date.now();
  const [s, d] = await Promise.all([speedEl.innerText(), distEl.innerText()]);
  return { t, s: s.trim().replace(/\s+/g, " "), d: d.trim().replace(/\s+/g, " ") };
};
const autodriveState = async () => {
  const text = (await labelEl.count()) ? (await labelEl.first().innerText()).trim() : "";
  // The original identifies the element by id (`f(e, "id", "dash-autodrive")`,
  // nodes/3.da2ad8c8.js:18464); the port carries the same id and a class.
  const root = page.locator("#dash-autodrive");
  const cls = (await root.count())
    ? ((await root.first().getAttribute("class")) ?? "")
    : ((await page.locator(".dash-autodrive").first().getAttribute("class")) ?? "");
  return { text, active: /active/i.test(cls), cls: cls.slice(0, 120) };
};
const tap = async (code) => {
  await page.keyboard.down(code);
  await page.waitForTimeout(100);
  await page.keyboard.up(code);
  await page.waitForTimeout(450);
};
const states = [];
states.push({ step: "initial", ...(await autodriveState()) });
await tap("KeyG");
states.push({ step: "G1", ...(await autodriveState()) });
await tap("KeyG");
states.push({ step: "G2", ...(await autodriveState()) });
await tap("KeyF");
states.push({ step: "F", ...(await autodriveState()) });
await page.waitForTimeout(1000);

const samples = [];
samples.push(await read());
const t0 = Date.now();
await page.keyboard.down("ShiftLeft");
await page.keyboard.down("KeyW");
const downMs = Date.now() - t0;
while (Date.now() - t0 < Number(holdArg)) {
  await page.waitForTimeout(250);
  samples.push({ ...(await read()), phase: "W" });
}
await page.keyboard.up("KeyW");
await page.keyboard.up("ShiftLeft");
const tUp = Date.now();
while (Date.now() - tUp < Number(coastArg)) {
  await page.waitForTimeout(250);
  samples.push({ ...(await read()), phase: "coast" });
}
states.push({ step: "end", ...(await autodriveState()) });
await page.screenshot({ path: `${prefix}-end.png` });
console.log(JSON.stringify({ side, hash, prefix, downMs, holdMs: tUp - t0, states, logs: logs.slice(0, 8), samples: samples.map((x) => [x.t - samples[0].t, x.phase ?? "idle", x.s, x.d]) }));
await browser.close();
