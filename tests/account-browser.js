// Isolated extension with deterministic SDK events and no Gmail or Worker traffic.
import assert from "node:assert/strict";
import { chromium } from "playwright";
import {
  mkdtempSync,
  copyFileSync,
  writeFileSync,
  readFileSync,
  rmSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
const folder = mkdtempSync(join(tmpdir(), "qp-accounts-"));
const write = (file, content) => writeFileSync(join(folder, file), content);
const manifest = JSON.parse(readFileSync("scripts/manifest.template.json"));
delete manifest.options_ui;
for (const file of [
  "icon.png",
  "connection.js",
  "pairing.js",
  "theme.css",
  "integration.js",
  "gmail.js",
  "gmail.css",
  "filter.js",
  "live.js",
  "gmail-api.js",
  "gmail-sync.js",
  "oauth.js",
  "rows.js",
  "activity.js",
  "activity.css",
  "activity.html",
])
  copyFileSync("extension/" + file, join(folder, file));
write("manifest.json", JSON.stringify(manifest));
write(
  "background.js",
  `
const realFetch=globalThis.fetch;
globalThis.calls=[];
chrome.permissions.contains=async()=>true;
globalThis.cleared=[];
chrome.notifications.clear=async id=>{cleared.push(id);return true;};
globalThis.fetch=(url,opts)=>{
  if(url.startsWith("chrome-extension:"))return realFetch(url,opts);
  calls.push([url,opts.method,opts.body]);
  return Promise.resolve(Response.json({events:[],ok:true}));
};
` + readFileSync("extension/background.js", "utf8"),
);
write(
  "inboxsdk.js",
  `
globalThis.InboxSDK={load:async (version,id,options)=>{
 if(!id.startsWith("sdk_Quietpost_")||options.eventTracking||options.globalErrorLogging)throw Error("SDK options");
 const owner=location.search.includes("other")?"second@example.test":"first@example.test";
 const setup=fn=>document.readyState==="loading"?document.addEventListener("DOMContentLoaded",fn):fn();
 return {
 User:{getEmailAddress:()=>owner},
 Lists:{registerThreadRowViewHandler:fn=>setup(()=>{
 for(const el of document.querySelectorAll("tr"))fn({getElement:()=>el,on(){},getThreadIDIfStableAsync:async()=>el.dataset.stable});
 })},
 Compose:{registerComposeViewHandler:fn=>setup(()=>{
 for(const el of document.querySelectorAll("[role=dialog]")){
 const events={};
 fn({getBodyElement:()=>el.querySelector("[contenteditable]"),getSubject:()=>"Identical",getThreadID:()=>null,on:(key,cb)=>events[key]=cb});
 el.querySelector(".aoO").addEventListener("click",()=>events.presending());
 el.addEventListener("qpTestCancel",()=>events.sendCanceled());
 el.addEventListener("qpTestSent",()=>events.sent({getMessageID:async()=>"message-"+el.id,getThreadID:async()=>"thread-"+el.id}));
 }
 })},
 Conversations:{registerMessageViewHandlerAll:fn=>setup(()=>{
 const el=document.querySelector("#message");
 const handlers={};let expanded=false;
 fn({getElement:()=>el,isLoaded:()=>true,getViewState:()=>expanded?"EXPANDED":"COLLAPSED",getDateString:()=>new Date(Date.now()+5000).toISOString(),getBodyElement:()=>el,getSender:()=>({emailAddress:el.dataset.sender||owner}),getMessageIDAsync:async()=>el.dataset.id||"message-first",getThreadView:()=>({getThreadIDAsync:async()=>"thread-first"}),on:(key,cb)=>handlers[key]=cb});
 el.addEventListener("qpTestView",()=>{expanded=true;handlers.viewStateChange()});
 })}};
}};
`,
);
let ctx;
try {
  ctx = await chromium.launchPersistentContext("", {
    channel: "chromium",
    headless: true,
    args: [
      "--disable-extensions-except=" + folder,
      "--load-extension=" + folder,
    ],
  });
  const worker =
    ctx.serviceWorkers()[0] || (await ctx.waitForEvent("serviceworker"));
  await worker.evaluate(() =>
    chrome.storage.local.set({
      connection: {
        origin: "https://worker.fixture.workers.dev",
        key: "a".repeat(64),
      },
    }),
  );
  const dashboard = await ctx.newPage();
  const app = "chrome-extension://" + new URL(worker.url()).host;
  const messages = () =>
    worker.evaluate(async () =>
      Object.entries(await chrome.storage.local.get(null))
        .filter(([key]) => key.startsWith("m_"))
        .map(([, m]) => m),
    );
  async function waitFor(predicate) {
    for (let i = 0; i < 60; i++) {
      const records = await messages();
      if (predicate(records)) return records;
      await new Promise((r) => setTimeout(r, 60));
    }
    throw Error("Timed out waiting for records");
  }
  const createPage = async (slot, account) => {
    const page = await ctx.newPage();
    page.setDefaultTimeout(3500);
    await page.route("**/*", (r) =>
      r.request().resourceType() === "document"
        ? r.fulfill({
            contentType: "text/html",
            body: `<!doctype html><body><header style="display:flex"><form role="search"></form><a href="https://accounts.google.com/SignOutOptions" aria-label="Google Account: Owner (${account}@example.test)">User</a></header>
 <div id="message"></div><div class="a3s" hidden id="collapsed"></div>
 <table>${["first", "second"].map((id) => '<tr class="zA" data-stable="thread-' + id + '"><td class="y6"><span class="bog">Identical</span></td></tr>').join("")}</table>
 ${["first", "second", "third"].map((id) => '<div role="dialog" id="' + id + '"><input name="subjectbox" value="Identical"><input name="to" value="person@example.test"><div role="textbox" contenteditable="true">Text</div><div><button class="aoO" role="button">Send</button></div></div>').join("")}</body>`,
          })
        : r.abort(),
    );
    await page.goto(
      "https://mail.google.com/mail/u/" +
        slot +
        "/?" +
        (account === "second" ? "other" : "main") +
        "#sent",
    );
    await page.locator(".qp-launch").waitFor();
    return page;
  };
  const a = await createPage(0, "first");
  const trigger = (page, id, event) =>
    page
      .locator("#" + id)
      .evaluate((el, e) => el.dispatchEvent(new CustomEvent(e)), event);
  await a.locator("#third .aoO").click();
  await trigger(a, "third", "qpTestCancel");
  assert.equal(await a.locator("#third img").count(), 0);
  assert.equal((await messages()).length, 0);
  for (const id of ["first", "second"])
    await a.locator("#" + id + " .aoO").click();
  assert.equal((await messages()).length, 0);
  for (const id of ["second", "first"]) await trigger(a, id, "qpTestSent");
  const records = await waitFor(
    (ms) => ms.length === 2 && ms.every((m) => m.messageId && m.threads.length),
  );
  for (const m of records)
    assert.equal(m.threads[0], m.messageId.replace("message-", "thread-"));
  const first = records.find((r) => r.messageId === "message-first");
  await a.locator(".qp-opens").nth(1).waitFor();
  await worker.evaluate(async (id) => {
    const key = "m_" + id;
    const m = (await chrome.storage.local.get(key))[key];
    const stamp = Date.now();
    Object.assign(m, {
      alertType: "likely",
      alertSeq: 8,
      lastAlert: stamp,
      events: [
        { seq: 8, stamp, mid: id, signal: "client", sent: stamp - 45000 },
      ],
    });
    await chrome.storage.local.set({ [key]: m });
  }, first.id);
  await trigger(a, "message", "qpTestView");
  await waitFor((ms) => ms.find((m) => m.id === first.id)?.views.length === 1);
  assert.equal(
    (await messages()).find((m) => m.id !== first.id).views.length,
    0,
  );
  assert.deepEqual(await worker.evaluate(() => globalThis.cleared), [first.id]);
  const b = await createPage(0, "second");
  await b.locator("#first .aoO").click();
  await trigger(b, "first", "qpTestSent");
  await waitFor((ms) => ms.length === 3 && ms.every((m) => m.messageId));
  await b.locator(".qp-opens").first().waitFor();
  assert.equal(await b.locator(".qp-opens").count(), 1);
  await b.evaluate((id) => {
    document.querySelector("#collapsed").hidden = false;
    document.querySelector("#collapsed").innerHTML =
      '<img data-src="https://worker.fixture.workers.dev/p/' + id + '.gif">';
  }, first.id);
  const again = await createPage(2, "first");
  await again.locator(".qp-opens").nth(1).waitFor();
  assert.equal(await b.locator(".qp-receipt").count(), 0);
  assert.equal(
    (await messages()).find((m) => m.id === first.id).views.length,
    1,
  );
  await b.evaluate(() => {
    const toast = document.createElement("div");
    toast.setAttribute("role", "alert");
    toast.textContent = "Message sent";
    document.body.append(toast);
  });
  await b.waitForTimeout(300);
  await b
    .locator("[role=alert]")
    .evaluate((el) => (el.textContent = "Sending undone."));
  await waitFor((ms) => ms.length === 2);
  await b.locator(".qp-opens").waitFor({ state: "detached" });
  await worker.evaluate(async () => {
    const id = "a".repeat(32);
    await chrome.storage.local.set({
      ["m_" + id]: {
        id,
        scope: "0",
        subject: "Legacy",
        sent: Date.now(),
        events: [],
        views: [],
        to: "test",
      },
    });
  });
  await dashboard.goto(app + "/activity.html");
  await dashboard.locator("#account").selectOption("legacy");
  await dashboard.getByRole("button", { name: /Legacy/ }).waitFor();
  await dashboard
    .getByLabel("Original Gmail account")
    .selectOption("second@example.test");
  await dashboard.getByRole("button", { name: "Assign message" }).click();
  await waitFor((ms) =>
    ms.some((m) => m.subject === "Legacy" && m.scope === "second@example.test"),
  );
  await dashboard.locator("#account").selectOption("first@example.test");
  assert.equal(await dashboard.locator(".item").count(), 2);
  assert.equal(
    await dashboard.locator(".item").filter({ hasText: "Legacy" }).count(),
    0,
  );
  const reply = async (sender, id, text) => {
    await again.locator("#message").evaluate(
      (el, [sender, id, text]) => {
        el.dataset.sender = sender;
        el.dataset.id = id;
        el.innerHTML = text;
      },
      [sender, id, text],
    );
    await trigger(again, "message", "qpTestView");
  };
  await reply("postmaster@example.test", "failure-1", "Address not found");
  await waitFor((ms) => ms.some((m) => m.id === first.id && m.bounced));
  await reply(
    "person@example.test",
    "response-1",
    "Got it<blockquote>stop tracking</blockquote>",
  );
  await waitFor((ms) => ms.some((m) => m.id === first.id && m.replied));
  assert.equal(await again.locator("#third .qp-track").isDisabled(), false);
  await reply("person@example.test", "response-2", "Stop tracking.<br>Thanks");
  await again.locator("#third .qp-track:disabled").waitFor();
  assert.equal(await b.locator("#third .qp-track").isDisabled(), false);
  await again.locator("#third .aoO").click();
  assert.equal(await again.locator("#third img").count(), 0);
  await dashboard.locator("#privacy").click();
  await dashboard
    .locator("#excluded")
    .getByText("person@example.test")
    .waitFor();
  await dashboard.locator("#excluded button").click();
  await dashboard.locator("#address").fill("secret@example.test");
  await dashboard.locator("#add button").click();
  await dashboard
    .locator("#excluded")
    .getByText("secret@example.test")
    .waitFor();
  await dashboard.locator("#footer").check();
  await dashboard.locator("#done").click();
  await again.locator("#third").evaluate((el) => {
    const input = document.createElement("input");
    input.name = "bcc";
    input.value = "secret@example.test";
    el.append(input);
  });
  await again.locator("#third .qp-track:disabled").waitFor();
  await again.locator("#third .aoO").click();
  assert.equal(await again.locator("#third img").count(), 0);
  await again.locator("[name=bcc]").evaluate((el) => el.remove());
  await again.locator("#third .qp-track:enabled").waitFor();
  await again.locator("#third .aoO").click();
  assert.equal(await again.locator("#third img").count(), 1);
  assert.match(await again.locator("#third").textContent(), /Reply with/);
  await trigger(again, "third", "qpTestCancel");
  await again.waitForTimeout(250);
  assert.doesNotMatch(
    await again.locator("#third").textContent(),
    /Reply with/,
  );
  const calls = await worker.evaluate(() => globalThis.calls);
  for (const [url, , body] of calls) {
    assert.match(
      url,
      /^https:\/\/worker\.fixture\.workers\.dev\/((messages|prepare)\/[a-f0-9]{32}|live-ticket|events\?after=\d+|ready)$/,
    );
    assert.equal(body, undefined);
  }
  assert.equal(
    calls.filter(
      ([url, method]) => method === "POST" && url.includes("/messages/"),
    ).length,
    3,
  );
  assert.equal(calls.filter(([, method]) => method === "DELETE").length, 3);
  console.log(
    "Verified SDK confirmation, simultaneous sends, cancellation, undo, account isolation, expansion, legacy assignment and Worker data boundaries",
  );
} finally {
  await ctx?.close();
  rmSync(folder, { recursive: true, force: true });
}
