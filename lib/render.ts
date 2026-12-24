import type { Browser } from "playwright-core";
import { openGate } from "./gate.ts";
import { BROWSER } from "./fetch-page.ts";
import { addFreezer, markVisuals, placeStills } from "./visuals.ts";

export type Rendered = { html: string; url: string; stills: Map<number, Uint8Array> };

const MOST_STILLS = 80;
/** The platform stops the work at 300 seconds. Saving needs some of that. */
const TIME = 200_000;
/** An empty box makes a very small file for its size. */
const BLANK = 0.0105;

const LOCAL = process.env.READER_CHROME;
export const canRender = () => !!process.env.VERCEL || !!LOCAL;

async function launch(proxy: string): Promise<Browser> {
  const { chromium } = await import("playwright-core");
  const settings = { proxy: { server: proxy, bypass: "<-loopback>" }, env: { HOME: "/tmp", PATH: process.env.PATH ?? "" } };
  const extra = ["--force-webrtc-ip-handling-policy=disable_non_proxied_udp", "--hide-scrollbars"];
  if (LOCAL) return chromium.launch({ ...settings, executablePath: LOCAL, args: extra });
  const { default: lambda } = await import("@sparticuz/chromium");
  const executablePath = await lambda.executablePath();
  // The library puts the fonts and shared files where the browser looks for them, through these variables.
  const env = { ...settings.env, ...Object.fromEntries(["LD_LIBRARY_PATH", "FONTCONFIG_PATH", "HOME"].flatMap((k) => (process.env[k] ? [[k, process.env[k]!]] : []))) };
  return chromium.launch({ ...settings, env, executablePath, args: [...lambda.args, ...extra], headless: true });
}

let queue: Promise<unknown> = Promise.resolve();
/**
 * One page at a time: a browser needs most of the memory.
 * `html` is the page's code, if the app already has it. The browser then does not ask the site for it again.
 */
export function render(url: string, html?: string): Promise<Rendered> {
  const job = queue.then(() => run(url, html));
  queue = job.catch(() => {});
  return job;
}

async function run(address: string, source?: string): Promise<Rendered> {
  const end = Date.now() + TIME, left = () => end - Date.now();
  const gate = await openGate();
  let browser: Browser | undefined;
  try {
    browser = await launch(gate.address);
    const page = await browser.newPage({
      viewport: { width: 1280, height: 900 }, deviceScaleFactor: 1.5, userAgent: BROWSER, locale: "en-US",
      reducedMotion: "reduce", colorScheme: "light", acceptDownloads: false,
    });
    await page.addInitScript(addFreezer);
    const freeze = (on: boolean) => page.evaluate((on) => (window as unknown as { readerFreeze(on: boolean): void }).readerFreeze(on), on);
    page.setDefaultTimeout(15_000);
    const broken = new Set<unknown>();
    page.on("response", (r) => { if (r.status() >= 400 && r.request().isNavigationRequest()) broken.add(r.frame()); });
    page.on("dialog", (d) => void d.dismiss().catch(() => {}));
    if (source) await page.route((u) => u.href === new URL(address).href, (r) => (r.request().isNavigationRequest() ? r.fulfill({ contentType: "text/html; charset=utf-8", body: source }) : r.continue()), { times: 1 });
    const res = await page.goto(address, { waitUntil: "domcontentloaded", timeout: 40_000 });
    if (res && res.status() >= 400) throw new Error(`The site refused the request (${res.status()}).`);
    await page.waitForLoadState("load", { timeout: 12_000 }).catch(() => {});

    // Many pages load or draw a part only when it comes into view.
    for (let y = 0, n = 0; n < 90 && left() > TIME * 0.7; n++) {
      const height = await page.evaluate((y) => { scrollTo(0, y); return document.documentElement.scrollHeight; }, y);
      if (y >= height) break;
      y += Math.max(700, height / 80);
      await page.waitForTimeout(130);
    }
    await page.waitForLoadState("networkidle", { timeout: 5_000 }).catch(() => {});

    const units = await page.evaluate(markVisuals);
    const stills = new Map<number, Uint8Array>();
    await freeze(true);
    // A slow server misses some at first. Those go to the end of the line and get more time.
    const line = units.slice(0, MOST_STILLS).map(({ n }) => ({ n, wait: 7_000 }));
    for (const { n, wait } of line) {
      if (left() < 15_000) break;
      try {
        const box = page.locator(`[data-reader-shot="${n}"]`);
        await box.scrollIntoViewIfNeeded({ timeout: 4_000 });
        // Each drawing gets a moment to run after it comes into view.
        const run = async (ms: number) => { await freeze(false); await page.waitForTimeout(ms); await freeze(true); };
        await run(250);
        // An embed that did not load shows an error page.
        const frame = await (await box.elementHandle())?.contentFrame();
        if (frame && (broken.has(frame) || frame.url().startsWith("chrome-error:"))) continue;
        const shot = () => box.screenshot({ type: "jpeg", quality: 84, timeout: Math.min(wait, left()) });
        const { width, height } = (await box.boundingBox()) ?? (await page.waitForTimeout(1_500), await box.boundingBox())!;
        const blank = (b: Buffer) => b.length < width * height * 2.25 * BLANK;
        let picture = await shot();
        if (blank(picture)) { await run(1_500); picture = await shot(); }
        if (!blank(picture)) stills.set(n, new Uint8Array(picture));
      } catch (e) {
        if (wait < 10_000) line.push({ n, wait: 30_000 });
        else console.warn(`Still ${n} failed: ${(e as Error).message.split("\n")[0]}`);
      }
    }
    const html = await page.evaluate(placeStills, { units, taken: [...stills.keys()] });
    console.log(`Rendered ${new URL(address).hostname}: ${stills.size} of ${units.length} visuals, ${line.length - Math.min(units.length, MOST_STILLS)} second tries, ${Math.round((TIME - left()) / 1000)} s`);
    return { html, url: page.url(), stills };
  } finally {
    await browser?.close().catch(() => {});
    gate.close();
  }
}
