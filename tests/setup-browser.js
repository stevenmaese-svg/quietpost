// Real unpacked extension in a disposable profile. Intercept Worker responses
// and simulate the Chrome permission prompt. No real sign-in or deployment.
import assert from "node:assert/strict";
import { chromium } from "playwright";
import {
  mkdtempSync,
  rmSync,
  cpSync,
  readFileSync,
  writeFileSync,
  mkdirSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { manifestFor } from "../scripts/gmail-client.js";
const dir = mkdtempSync(join(tmpdir(), "quietpost-onboarding-"));
const origin = "https://quietpost-demo.example.workers.dev";
const key = "a".repeat(64);
let ctx;
try {
  cpSync("extension", dir, {
    recursive: true,
    filter: (p) => !p.endsWith("private.json") && !p.endsWith("_metadata"),
  });
  writeFileSync(join(dir, "manifest.json"), JSON.stringify(manifestFor(null)));
  const bg = join(dir, "background.js");
  writeFileSync(
    bg,
    `
  globalThis.network=[];
  chrome.permissions.contains=async ({origins})=>origins[0]==="${origin}/*";

  globalThis.fetch=async (url,opts)=>{
    if(url.startsWith("${origin}/events?"))return Response.json({events:[]});
    network.push(url);
    if(url!=="${origin}/ready"||opts.headers.Authorization!=="Bearer ${key}")return new Response("Unauthorized",{status:401});
    return Response.json({ready:true})
  };
  ` + readFileSync(bg, "utf8"),
  );
  ctx = await chromium.launchPersistentContext("", {
    channel: "chromium",
    headless: true,
    args: ["--disable-extensions-except=" + dir, "--load-extension=" + dir],
  });
  const worker =
    ctx.serviceWorkers()[0] ||
    (await ctx.waitForEvent("serviceworker", { timeout: 8000 }));
  for (
    let i = 0;
    i < 40 && !ctx.pages().some((p) => p.url().endsWith("/setup.html"));
    i++
  )
    await new Promise((r) => setTimeout(r, 100));
  const page = ctx.pages().find((p) => p.url().endsWith("/setup.html"));
  assert.ok(
    page,
    "Missing setup page · " +
      JSON.stringify(
        await worker.evaluate(async () => ({
          tabs: (await chrome.tabs.query({})).map((t) => t.url),
          manifest: chrome.runtime.getManifest().options_ui,
        })),
      ),
  );
  page.setDefaultTimeout(5000);
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.waitForSelector("#deploy h2");
  const screenshot = async (name) => {
    if (!process.env.STORE_IMAGES) return;
    mkdirSync(process.env.STORE_IMAGES, { recursive: true });
    await page.screenshot({
      path: join(process.env.STORE_IMAGES, name + ".png"),
    });
  };
  await screenshot("01-setup");
  await page.evaluate(() => {
    globalThis.permissions = [];
    chrome.permissions.remove = async () => true;
    chrome.permissions.request = async (value) => {
      permissions.push(value);
      return permissions.length > 1;
    };
  });
  await page.click("#next");
  const send = async (pair) =>
    page.setInputFiles("#file", {
      name: "quietpost-pairing.json",
      mimeType: "application/json",
      buffer: Buffer.from(JSON.stringify(pair)),
    });
  await send({ origin: origin + ".evil", key });
  await page.getByText(/Choose a valid/).waitFor();
  assert.ok(await page.isDisabled("#connect"));
  await send({ origin, key: "b".repeat(64) });
  await page.click("#connect");
  await page.getByText(/Chrome needs permission/).waitFor();
  assert.deepEqual(await worker.evaluate(() => network), []);
  await page.click("#connect");
  await page
    .getByText(/rejected the owner key/)
    .waitFor()
    .catch(async (e) => {
      console.log(await page.innerText("#status"));
      throw e;
    });
  assert.deepEqual(
    await worker.evaluate(() => chrome.storage.local.get("connection")),
    {},
  );
  await send({ origin, key });
  await page.getByText(/Verify this address/).waitFor();
  assert.ok(!(await page.locator("body").innerText()).includes(key));
  await page.click("#connect");
  await page.waitForSelector("#ready");
  assert.ok(
    (await page.evaluate(() => globalThis.permissions)).every(
      (v) => v.origins.length === 1 && v.origins[0] === origin + "/*",
    ),
  );
  const rule = await worker.evaluate(() =>
    chrome.declarativeNetRequest.getDynamicRules(),
  );
  assert.equal(rule.length, 1);
  assert.equal(rule[0].condition.urlFilter, "|" + origin + "/p/");
  await screenshot("02-connected");
  await page.reload();
  await page.getByText(/Worker access was removed/).waitFor();
  await page.addInitScript(() => {
    chrome.permissions.contains = async () => true;
  });
  await page.reload();
  await page.waitForSelector("#ready");
  await page.click("#replace");
  await send({ origin: "https://wrong.example.workers.dev", key });
  await page.getByText(/another Worker/).waitFor();
  assert.ok(await page.isDisabled("#connect"));
  assert.deepEqual(
    await worker.evaluate(() => chrome.storage.local.get("connection")),
    { connection: { origin, key } },
  );
  await page.click("#back");
  await page.click('a[href="activity.html"]');
  await page.waitForSelector("#sync:enabled");
  assert.equal(
    await page.evaluate(
      (pair) => chrome.runtime.sendMessage({ op: "pair", pair }),
      { origin, key },
    ),
    null,
  );
  if (process.env.STORE_IMAGES) {
    await worker.evaluate(async () => {
      const state = {
        accounts: ["alex@example.com"],
        lastSync: Date.now(),
        problem: false,
      };
      const samples = [
        [
          "Spring collection brief",
          "jamie",
          ["googlePrefetch", "client", "client"],
        ],
        ["Workshop details", "blair", ["client"]],
        ["Updated floor plan", "riley", []],
        ["Illustration proofs", "sam", ["google"]],
        ["Wednesday planning session", "morgan", ["client"]],
        [
          "Invitation to the studio tour",
          "drew",
          ["client", "client", "client"],
        ],
      ];
      for (const [i, [subject, recipient, signals]] of samples.entries()) {
        const sent = Date.now() - 3600000 * (i + 1),
          id = (i + 1).toString().repeat(32);
        state["m_" + id] = {
          id,
          subject,
          scope: state.accounts[0],
          sent,
          to: recipient + "@example.com",
          views: [],
          confirmation: "sdk",
          events: signals.map((signal, j) => ({
            signal,
            seq: i * 10 + j + 1,
            stamp:
              sent + (signal === "googlePrefetch" ? 2000 : 420000 * (j + 1)),
            sent,
          })),
        };
      }
      await chrome.storage.local.set(state);
    });
    await page.reload();
    await page.getByText("Spring collection brief").first().waitFor();
    await page.waitForSelector("#sync:enabled");
    await screenshot("03-activity");
  }
  assert.deepEqual(errors, []);
  console.log(
    "Verified setup, exact Worker permission request, rejected credentials, dynamic rule, reload, sender isolation and profile lock.",
  );
} finally {
  await ctx?.close();
  rmSync(dir, { recursive: true, force: true });
}
