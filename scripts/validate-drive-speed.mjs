// node scripts/validate-drive-speed.mjs <orig|port> <scenario>
// Reads the HUD speed and distance readouts (.stat.speed / .stat.distance .stat-value)
// while holding W for 3 s at the start of a road, then coasting 1.5 s.
// On the original only CDP DOMStorage, keyboard input, screenshots and DOM reads are used.
import { createRequire } from "node:module";
const require = createRequire(import.meta.url);
const { chromium } = require(process.env.PLAYWRIGHT_CORE ?? "playwright-core");

const [side = "port", scenario = "hills"] = process.argv.slice(2);
if (!["orig", "port"].includes(side)) throw new Error("side must be orig or port");
const base = side === "orig" ? "http://127.0.0.1:8791" : "http://127.0.0.1:5173";
const graphics = { viewDistance: 1, detail: 1 };
let hash = "#A2-a@0";
let unlockDriftmas = false;
let vehicleType = 0;
if (scenario === "driftmas") { hash = "#D2-a@0"; unlockDriftmas = true; }
else if (scenario === "vehicle:coach") vehicleType = 1;
else if (scenario === "vehicle:bike") vehicleType = 2;
else if (scenario === "vehicle:drift") { vehicleType = 3; unlockDriftmas = true; }
else if (scenario !== "hills") throw new Error("unknown scenario " + scenario);

const browser = await chromium.launch({
  channel: "chrome",
  headless: true,
  args: ["--autoplay-policy=no-user-gesture-required"],
});
const context = await browser.newContext({ viewport: { width: 1280, height: 720 } });
const page = await context.newPage();
if (side === "orig") {
  const cdp = await context.newCDPSession(page);
  const storageId = { securityOrigin: base, isLocalStorage: true };
  await page.goto(base + "/favicon.svg", { waitUntil: "load", timeout: 60000 });
  await cdp.send("DOMStorage.setDOMStorageItem", { storageId, key: "settings_Graphics", value: JSON.stringify(graphics) });
  await cdp.send("DOMStorage.setDOMStorageItem", { storageId, key: "settings_Vehicle", value: JSON.stringify({ type: vehicleType }) });
  if (unlockDriftmas) await cdp.send("DOMStorage.setDOMStorageItem", { storageId, key: "enableDriftmasScene", value: "true" });
} else {
  await context.addInitScript(({ graphics, vehicleType, unlockDriftmas }) => {
    localStorage.setItem("settings_Graphics", JSON.stringify(graphics));
    localStorage.setItem("settings_Vehicle", JSON.stringify({ type: vehicleType }));
    if (unlockDriftmas) localStorage.setItem("enableDriftmasScene", "true");
  }, { graphics, vehicleType, unlockDriftmas });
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
const read = async () => {
  const t = Date.now();
  const [s, d] = await Promise.all([speedEl.innerText(), distEl.innerText()]);
  return { t, s: s.trim().replace(/\s+/g, " "), d: d.trim().replace(/\s+/g, " ") };
};
const samples = [];
samples.push(await read());
const t0 = Date.now();
await page.keyboard.down("KeyW");
const downMs = Date.now() - t0;
while (Date.now() - t0 < 3000) {
  await page.waitForTimeout(250);
  const r = await read();
  samples.push({ ...r, phase: "W" });
}
const tu0 = Date.now();
await page.keyboard.up("KeyW");
const upMs = Date.now() - tu0;
const tUp = Date.now();
while (Date.now() - tUp < 1500) {
  await page.waitForTimeout(250);
  const r = await read();
  samples.push({ ...r, phase: "coast" });
}
console.log(JSON.stringify({ side, scenario, downMs, upMs, holdMs: tUp - t0, samples: samples.map((x) => [x.t - samples[0].t, x.phase ?? "idle", x.s, x.d]) }));
await browser.close();
