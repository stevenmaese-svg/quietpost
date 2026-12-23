// Run the real manifest, service worker, dialogs and storage with simulated
// Chrome identity and Google responses. No account or live credentials.
import { chromium } from "playwright";
import assert from "node:assert/strict";
import {
  mkdtempSync,
  copyFileSync,
  writeFileSync,
  readFileSync,
  rmSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { manifestFor } from "../scripts/gmail-client.js";
const dir = mkdtempSync(join(tmpdir(), "quietpost-mail-"));
let ctx;
try {
  const manifest = manifestFor(
    "123456789012-quietposttestclient.apps.googleusercontent.com",
  );
  delete manifest.options_ui;
  delete manifest.content_scripts;
  for (const file of [
    "activity.js",
    "activity.html",
    "activity.css",
    "theme.css",
    "filter.js",
    "gmail-sync.js",
    "oauth.js",
    "gmail-api.js",
    "live.js",
    "icon.png",
    "connection.js",
    "pairing.js",
  ])
    copyFileSync("extension/" + file, join(dir, file));
  const write = (file, data) => writeFileSync(join(dir, file), data);
  write("manifest.json", JSON.stringify(manifest));
  write(
    "background.js",
    `
 const original=fetch;
 globalThis.calls=[];
 globalThis.prompts=[];
 chrome.identity.getAuthToken=async opts=>{prompts.push(opts.interactive);return {token:"google-only",grantedScopes:opts.scopes}};
 chrome.identity.clearAllCachedAuthTokens=async()=>{};
 chrome.permissions.contains=async()=>true;
 chrome.permissions.remove=async()=>true;
 globalThis.fetch=async(url,options)=>{
  if(url.startsWith("chrome-extension://"))return original(url,options);
  calls.push([url,options.method,options.headers.Authorization,options.body]);
  if(url.startsWith("https://worker.fixture.workers.dev/"))return Response.json({events:[],ok:true});
  if(url.includes("/profile?"))return Response.json({emailAddress:"owner@example.test"});
  const threadId="1911223344556677";
  return Response.json({id:threadId,messages:[
   {id:"1922334455667788",threadId,internalDate:String(Date.now()-65000),labelIds:["SENT"]},
   {id:"1933445566778899",threadId,internalDate:String(Date.now()-5000),labelIds:["INBOX"],payload:{headers:[{name:"From",value:"reader@example.test"}]}}
  ]});
 };
 ` + readFileSync("extension/background.js", "utf8"),
  );
  ctx = await chromium.launchPersistentContext("", {
    channel: "chromium",
    headless: true,
    args: ["--disable-extensions-except=" + dir, "--load-extension=" + dir],
  });
  const worker =
    ctx.serviceWorkers()[0] ||
    (await ctx.waitForEvent("serviceworker", { timeout: 9000 }));
  await worker.evaluate(() =>
    chrome.storage.local.set({
      connection: {
        origin: "https://worker.fixture.workers.dev",
        key: "a".repeat(64),
      },
    }),
  );
  const page = await ctx.newPage();
  page.setDefaultTimeout(5000);
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await worker.evaluate(async () => {
    const id = "a".repeat(32),
      scope = "owner@example.test";
    await chrome.storage.local.set({
      accounts: [scope, "other@example.test"],
      ["m_" + id]: {
        scope,
        id,
        subject: "Sample proposal",
        sent: Date.now() - 61000,
        events: [],
        to: "reader@example.test",
        recipients: ["reader@example.test"],
        messageId: "1922334455667788",
        verifiedThreads: ["1911223344556677"],
      },
    });
  });
  await page.addInitScript(() => {
    chrome.permissions.request = async () => true;
  });
  await page.goto(
    "chrome-extension://" +
      new URL(worker.url()).hostname +
      "/activity.html#gmail=owner%40example.test",
  );
  await page.locator("#mailConnect").waitFor();
  assert.deepEqual(await worker.evaluate(() => globalThis.prompts), []);
  await page.locator("#mailConnect").click();
  await page.locator("#mailRun").waitFor();
  assert.match(await page.locator("#mailInfo").innerText(), /1 of 1/);
  await page.locator("#mailRun").click();
  await page.locator("#mailRun:enabled").waitFor();
  if (process.env.GMAIL_SETTINGS)
    await page.screenshot({ path: process.env.GMAIL_SETTINGS });
  await page.locator("#mailDone").click();
  await page
    .locator("#detail")
    .getByText(/Reply observed/)
    .waitFor();
  assert.equal(await page.locator(".item .pill").innerText(), "No signal");
  await page.locator("#account").selectOption("other@example.test");
  await page.locator("#gmail").click();
  assert.equal(await page.locator("#mailConnect").isVisible(), false);
  assert.match(
    await page.locator("#mailInfo").innerText(),
    /other Gmail account/,
  );
  await page.locator("#mailDone").click();
  await page.locator("#account").selectOption("owner@example.test");
  await page.locator("#gmail").click();
  await page.locator("#mailDisconnect").click();
  await page.locator("#mailConnect:enabled").waitFor();
  assert.equal(
    await page
      .locator("#detail")
      .getByText(/Reply observed/)
      .count(),
    0,
  );
  const { prompts, calls, state } = await worker.evaluate(async () => ({
    prompts: globalThis.prompts,
    calls: globalThis.calls,
    state: await chrome.storage.local.get(null),
  }));
  assert.deepEqual(prompts, [true, false]);
  assert.equal(state.mailbox, undefined);
  assert.doesNotMatch(
    JSON.stringify(state),
    /google-only|tracker-only|"gmail":/,
  );
  assert.ok(calls.some(([url]) => url.includes("worker.fixture.workers.dev")));
  for (const [url, method, auth, body] of calls) {
    if (url.startsWith("https://worker.fixture.workers.dev/")) {
      assert.equal(auth, "Bearer " + "a".repeat(64));
      assert.match(url, /\/(ready|live-ticket|events\?after=\d+)$/);
    } else {
      assert.equal(new URL(url).origin, "https://gmail.googleapis.com");
      assert.equal(auth, "Bearer google-only");
      assert.equal(method, "GET");
    }
    assert.equal(body, undefined);
  }
  assert.deepEqual(errors, []);
  console.log(
    "Verified opt-in, account guard, background sync, local disconnect, separate credentials and no false open.",
  );
} finally {
  await ctx?.close();
  rmSync(dir, { recursive: true, force: true });
}
