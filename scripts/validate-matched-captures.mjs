// node scripts/validate-matched-captures.mjs <orig|port> <scenario> <outPrefix> [extraWaitMs]
// Controlled matched captures of the original offline copy (port 8791) and the
// reconstruction (port 5173). On the original only CDP DOMStorage, mouse/keyboard
// input and screenshots are used (no page script evaluation).
import { createRequire } from "node:module";
import os from "node:os";
const require = createRequire(import.meta.url);
const { chromium } = require(process.env.PLAYWRIGHT_CORE ?? "playwright-core");

const [side = "port", scenario = "driftmas", prefix = os.tmpdir() + "/cap", extraWaitArg = ""] = process.argv.slice(2);
if (!["orig", "port"].includes(side)) throw new Error("side must be orig or port");
const base = side === "orig" ? "http://127.0.0.1:8791" : "http://127.0.0.1:5173";
const graphics = { viewDistance: 1, detail: 1 };
let hash = "#A2-a@0";
let unlockDriftmas = false;
let vehicleType = 0;
let scenarioKind = "plain";
let locIndex = 0, timeIndex = 0;

if (scenario === "driftmas") {
  hash = "#D2-a@0";
  unlockDriftmas = true;
} else if (scenario === "driftmas-nosnow") {
  hash = "#D2-a@0";
  unlockDriftmas = true;
  graphics.snowEffects = false;
} else if (scenario.startsWith("offworld")) {
  const [, loc = "0", time = "0"] = scenario.split(":");
  hash = "#O2-abc@0";
  locIndex = Number(loc);
  timeIndex = Number(time);
  scenarioKind = "offworld-style";
} else if (scenario === "vehicle:coach") {
  vehicleType = 1;
} else if (scenario === "vehicle:bike") {
  vehicleType = 2;
} else if (scenario === "vehicle:drift") {
  vehicleType = 3;
  unlockDriftmas = true;
} else if (scenario === "hills") {
  hash = "#A2-a@0";
} else {
  throw new Error("unknown scenario " + scenario);
}

const extraWait = Number(extraWaitArg || (scenarioKind === "offworld-style" ? "6000" : "9000"));
const browser = await chromium.launch({
  channel: "chrome",
  headless: true,
  args: ["--autoplay-policy=no-user-gesture-required"],
});
const context = await browser.newContext({ viewport: { width: 1280, height: 720 } });
const page = await context.newPage();
const logs = [];
page.on("pageerror", (e) => logs.push("PAGEERROR: " + String(e.stack || e).slice(0, 500)));
page.on("console", (m) => {
  if (m.type() === "error" || m.type() === "warning") logs.push(m.type() + ": " + m.text().slice(0, 300));
});

if (side === "orig") {
  const cdp = await context.newCDPSession(page);
  const storageId = { securityOrigin: base, isLocalStorage: true };
  await page.goto(base + "/favicon.svg", { waitUntil: "load", timeout: 60000 });
  await cdp.send("DOMStorage.setDOMStorageItem", { storageId, key: "settings_Graphics", value: JSON.stringify(graphics) });
  await cdp.send("DOMStorage.setDOMStorageItem", { storageId, key: "settings_Vehicle", value: JSON.stringify({ type: vehicleType }) });
  if (unlockDriftmas) await cdp.send("DOMStorage.setDOMStorageItem", { storageId, key: "enableDriftmasScene", value: "true" });
  await cdp.send("DOMStorage.enable").catch(() => {});
} else {
  await context.addInitScript(({ graphics, vehicleType, unlockDriftmas }) => {
    localStorage.setItem("settings_Graphics", JSON.stringify(graphics));
    localStorage.setItem("settings_Vehicle", JSON.stringify({ type: vehicleType }));
    if (unlockDriftmas) localStorage.setItem("enableDriftmasScene", "true");
  }, { graphics, vehicleType, unlockDriftmas });
}

const t0 = Date.now();
const url = side === "orig"
  ? `${base}/${hash}`
  : `${base}/index.html?viewDistance=1&detail=1${hash}`;
await page.goto(url, { waitUntil: "load", timeout: 60000 });
await page.waitForTimeout(side === "orig" ? 2000 : 1200);
if (await page.$("#splash-begin")) await page.locator("#splash-begin").click();
if (side === "orig") {
  await page.waitForSelector("#ui-settings-bar", { timeout: 300000 });
} else {
  await page.waitForFunction(() => window.__SLOWROADS__?.app?.isLoaded === true, null, { timeout: 120000 });
}
const readyMs = Date.now() - t0;
await page.waitForTimeout(extraWait);

const tap = async (code, ms = 150) => {
  await page.keyboard.down(code);
  await page.waitForTimeout(ms);
  await page.keyboard.up(code);
};
const shot = (suffix) => page.screenshot({ path: `${prefix}-${suffix}.png` });

if (scenarioKind === "offworld-style") {
  await page.mouse.move(640, 700);
  await page.waitForTimeout(1000);
  await page.locator(".conf-tab-header").nth(1).click();
  await page.waitForTimeout(1000);
  const groups = await page.locator(".style-group").count();
  await page.locator(".style-group").nth(0).locator(".style-selection-option").nth(locIndex).click();
  await page.waitForTimeout(3000);
  await page.locator(".style-group").nth(1).locator(".style-selection-option").nth(timeIndex).click();
  await page.waitForTimeout(4000);
  await page.mouse.move(640, 150);
  await page.waitForTimeout(1500);
  if (groups) await shot("ui");
  await tap("KeyU");
  await page.waitForTimeout(4000);
  await shot("noui");
} else {
  await page.mouse.move(640, 300);
  await page.waitForTimeout(1000);
  await shot("ui");
  await tap("KeyU");
  await page.waitForTimeout(1200);
  await shot("noui");
  await page.keyboard.down("KeyW");
  await page.waitForTimeout(3000);
  await page.keyboard.up("KeyW");
  await page.waitForTimeout(300);
  await shot("w3");
  console.log("info", JSON.stringify({ side, scenario, readyMs, url: page.url(), logs: logs.slice(0, 20) }));
}
if (scenarioKind === "offworld-style") console.log("info", JSON.stringify({ side, scenario, readyMs, url: page.url(), logs: logs.slice(0, 20) }));
await browser.close();
