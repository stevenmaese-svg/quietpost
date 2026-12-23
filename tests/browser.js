import "./subject-layout.js";
import { chromium } from "playwright";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
const folder = path.resolve(process.env.TEST_EXTENSION || "extension");
const { origin, key } = {
  origin: "https://quietpost.localtest.workers.dev",
  key: process.env.TEST_KEY,
};
if (!/^http:\/\/127\.0\.0\.1:\d+$/.test(process.env.TEST_LOCAL))
  throw Error("Use npm run integration.");
const fetch = (url, opts) =>
  globalThis.fetch(url.replace(origin, process.env.TEST_LOCAL), opts);
const context = await chromium.launchPersistentContext("", {
  channel: "chromium",
  headless: true,
  args: ["--disable-extensions-except=" + folder, "--load-extension=" + folder],
});
const mid = [];
const api = async (path, method = "GET") =>
  (
    await fetch(origin + path, {
      method,
      headers: { Authorization: "Bearer " + key },
    })
  ).json();
try {
  const bg =
    context.serviceWorkers()[0] ||
    (await context.waitForEvent("serviceworker", { timeout: 10000 }));
  const id = new URL(bg.url()).host;
  const setup = await context.newPage();
  await setup.goto("chrome-extension://" + id + "/setup.html");
  await setup.click("#next");
  await setup.setInputFiles("#file", {
    name: "quietpost-pairing.json",
    mimeType: "application/json",
    buffer: Buffer.from(JSON.stringify({ origin, key })),
  });
  await setup.click("#connect");
  await setup.waitForSelector("#ready", { timeout: 15000 });
  const dashboard = await context.newPage();
  dashboard.on("pageerror", (e) => console.log("dashboard", e.message));
  await dashboard.goto("chrome-extension://" + id + "/activity.html");
  await dashboard.waitForSelector("#sync:enabled");
  const page = await context.newPage();
  page.setDefaultTimeout(7000);
  page.on("pageerror", (e) => console.log("compose", e.message));
  const fixture =
    '<div role="dialog"><input name="subjectbox" value="Review the proposal"><input name="to" value="alex@example.test"><div contenteditable="true" role="textbox"><a href="https://example.org/doc?ref=sample#part">Original link</a></div><div><div class="aoO" role="button" data-tooltip="Send (⌘Enter)">Send</div></div></div>';
  await page.route("https://mail.google.com/**", (r) =>
    r.fulfill({
      contentType: "text/html",
      body:
        '<!doctype html><html><body style="font:15px Arial;padding:22px"><header style="display:flex;background:#f6f8fc;padding:10px;align-items:center"><b aria-label="Google Account: Sample (owner@example.test)" style="width:180px">Gmail</b><div style="flex:1 1 auto"><form role="search" style="max-width:480px;background:#e8eef5;padding:12px;border-radius:24px">Search mail</form></div><div id="help">Help</div></header><main style="padding:24px"><h2>Review the proposal</h2></main>' +
        fixture +
        fixture +
        "</body></html>",
    }),
  );
  await page.goto("https://mail.google.com/mail/u/0/");
  const first = page.locator("[role=dialog]").first(),
    btn = first.locator(".qp-track");
  await btn.waitFor();
  const launch = page.locator("header > .qp-launch");
  await launch.waitFor();
  const textColor = (locator) =>
    locator.evaluate((el) => getComputedStyle(el).color);
  assert.equal(await textColor(launch), "rgb(17, 75, 168)");
  await page.evaluate(() => {
    const snov = document.createElement("div");
    snov.className = "inboxsdk__appButton";
    snov.style.cssText =
      "width:57px;height:48px;display:flex;align-items:center;justify-content:center";
    snov.innerHTML =
      '<a><div class="inboxsdk__button_icon snv_btn" style="width:40px;height:40px;display:grid;place-items:center;color:#755bc8">Snov</div></a>';
    document.querySelector("#help").before(snov);
  });
  const aligned = page.locator(
    "header > .qp-launch + .inboxsdk__appButton .snv_btn",
  );
  await aligned.waitFor();
  async function verifyAlignment() {
    const [left, right] = await Promise.all([
      launch.boundingBox(),
      aligned.boundingBox(),
    ]);
    assert.ok(
      Math.abs(left.y + left.height / 2 - (right.y + right.height / 2)) < 1,
    );
    assert.ok(
      left.x + left.width <= right.x && right.x - left.x - left.width < 20,
    );
    assert.equal(await page.locator(".qp-launch").count(), 1);
  }
  await verifyAlignment();
  await page.evaluate(() => {
    const original = document.querySelector(".inboxsdk__appButton");
    document.querySelector("header").append(original.cloneNode(true));
    original.remove();
  });
  await aligned.waitFor();
  await verifyAlignment();
  console.log(
    "Verified launcher placement before Snov.io and alignment after toolbar rebuild",
  );

  assert.equal(await page.locator(".qp-track").count(), 2);
  assert.equal(await page.locator("img").count(), 0);
  let blocked = false;
  page.on("requestfailed", (r) => {
    if (
      r.url().startsWith(origin + "/p/") &&
      r.failure().errorText.includes("BLOCKED")
    )
      blocked = true;
  });
  assert.equal(await btn.getAttribute("aria-pressed"), "true");
  const other = page.locator("[role=dialog]").last();
  assert.equal(
    await other.locator(".qp-track").getAttribute("aria-pressed"),
    "true",
  );
  await first.evaluate((el) => el.setAttribute("data-draft-id", "draft-first"));
  await btn.click();
  assert.equal(await btn.getAttribute("aria-pressed"), "false");
  assert.equal(
    await other.locator(".qp-track").getAttribute("aria-pressed"),
    "true",
  );
  await first.evaluate((el) => {
    const parent = el.parentElement;
    el.remove();
    const fresh = el.cloneNode(true);
    fresh.querySelector(".qp-track").remove();
    parent.insertBefore(fresh, parent.querySelector("[role=dialog]"));
  });
  await btn.waitFor();

  assert.equal(await btn.getAttribute("aria-pressed"), "false");
  await first.locator("[contenteditable]").evaluate((el) => {
    const img = document.createElement("img");
    img.src =
      "data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7";
    el.append(img);
  });
  await first.locator("[contenteditable]").evaluate((body, origin) => {
    const quoted = document.createElement("img");
    quoted.src = origin + "/p/" + "a".repeat(32) + ".gif";
    body.append(quoted);
  }, origin);
  await first.locator(".aoO").click();
  assert.equal(await first.locator("img").count(), 1);
  assert.ok(
    (await first.locator("img").getAttribute("src")).startsWith(
      "data:image/gif",
    ),
  );
  assert.equal(await dashboard.locator(".item").count(), 0);
  await first.locator("img").evaluate((img) => img.remove());
  await btn.click();
  assert.equal(await first.locator("img").count(), 0);
  await first.locator(".aoO").click();
  assert.equal(
    await first.locator("a").getAttribute("href"),
    "https://example.org/doc?ref=sample#part",
  );
  const pixel = await first.locator("img").getAttribute("src");
  const message = pixel.split("/").at(-1).slice(0, 32);
  mid.push(message);
  assert.equal(await dashboard.locator(".item").count(), 0);
  const sentNotice = (el) => {
    el.remove();
    document.querySelector("[role=alert]")?.remove();
    const toast = document.createElement("div");
    toast.setAttribute("role", "alert");
    toast.textContent = "Message sent. Undo";
    document.body.append(toast);
  };
  await first.evaluate(sentNotice);
  await dashboard.waitForSelector(".item", { timeout: 9000 });
  await dashboard
    .locator(".item")
    .getByText("No signal", { exact: true })
    .waitFor({ timeout: 8500 });
  await page.waitForTimeout(600);
  console.log("Direct request blocked:", blocked);
  assert.ok(blocked);
  assert.equal(
    (await api("/events")).events.filter((e) => e.mid === message).length,
    0,
  );
  assert.equal((await fetch(origin + "/events")).status, 401);
  const gif = await fetch(pixel, {
    headers: { "User-Agent": "Proofpoint Automation" },
  });
  assert.equal(gif.headers.get("content-type"), "image/gif");
  assert.equal(
    Buffer.from(await gif.arrayBuffer()).toString("ascii", 0, 6),
    "GIF89a",
  );
  const check = await api("/events");
  const event = check.events.find((e) => e.mid === message);
  assert.equal(event.signal, "scanner");
  assert.deepEqual(Object.keys(event).sort(), [
    "mid",
    "sent",
    "seq",
    "signal",
    "stamp",
  ]);
  await dashboard.click("#sync");
  await dashboard.waitForSelector("text=Security scanner signature", {
    timeout: 7000,
  });
  await page.evaluate((src) => {
    const container = document.createElement("div");
    container.innerHTML =
      '<div class="a3s">Please review the proposal when you get a chance.<img width="1" height="1" src="' +
      src +
      '"></div>';
    document.querySelector("main").append(container);
  }, pixel);
  await page.waitForSelector(".qp-receipt");
  assert.equal(
    await textColor(page.locator(".qp-receipt")),
    "rgb(199, 51, 62)",
  );
  assert.equal(
    await textColor(dashboard.locator(".item .pill")),
    "rgb(199, 51, 62)",
  );
  await fetch(pixel, { headers: { "User-Agent": "Mozilla/5.0 Firefox/100" } });
  await dashboard.click("#sync");
  await dashboard.getByText("Possible self-view").waitFor({ timeout: 6000 });
  const pagesBefore = context.pages().length;
  await page.locator(".qp-receipt").click();
  await page.locator(".qp-details:visible").waitFor();
  await page.locator(".qp-launch").click();
  await page.locator(".qp-panel").waitFor();
  await page.waitForTimeout(800);
  assert.equal(context.pages().length, pagesBefore);
  assert.equal(await page.locator(".a3s .qp-result").count(), 0);
  if (process.env.GMAIL_PREVIEW)
    await page.screenshot({ path: process.env.GMAIL_PREVIEW });
  await page.keyboard.press("Escape");
  await page.locator(".qp-panel").waitFor({ state: "detached" });
  await page.locator(".qp-receipt").click();
  assert.equal(await page.locator(".qp-details:visible").count(), 0);
  await dashboard.click("#settings");
  await dashboard.selectOption("#alerts", "likely");
  await dashboard.click("[value=save]");
  await dashboard.evaluate(() => document.fonts.ready);
  if (process.env.PREVIEW)
    await dashboard.screenshot({ path: process.env.PREVIEW });
  await dashboard.click(".foot button");
  await dashboard.click("button[value=delete]");
  await dashboard.waitForSelector("text=No tracked mail yet", {
    timeout: 6000,
  });
  assert.equal(
    (await api("/events")).events.filter((e) => e.mid === message).length,
    0,
  );
  const second = page.locator("[role=dialog]").last();
  await second.locator("[contenteditable]").evaluate((el, src) => {
    const block = document.createElement("blockquote"),
      img = document.createElement("img");
    img.src = src;
    block.append(img);
    el.append(block);
  }, pixel);
  await second.locator("[contenteditable]").press("Meta+Enter");
  assert.equal(await second.locator("img").count(), 1);
  assert.equal(await second.locator("blockquote img").count(), 0);
  mid.push(
    (await second.locator("img").getAttribute("src"))
      .split("/")
      .at(-1)
      .slice(0, 32),
  );
  assert.notEqual(mid.at(-1), message);
  await second.evaluate(sentNotice);
  await dashboard.waitForSelector(".item", { timeout: 6000 });
  await dashboard
    .locator(".item")
    .getByText("No signal", { exact: true })
    .waitFor({ timeout: 8500 });
  const pixel2 = origin + "/p/" + mid.at(-1) + ".gif";
  await page.waitForTimeout(15500);
  for (let i = 0; i < 2; i++)
    await fetch(pixel2, {
      headers: { "User-Agent": "Mozilla/5.0 Firefox/123.0" },
    });
  // No refresh button here. The live socket should update the count before the next regular poll.
  await dashboard
    .locator(".item")
    .getByText("Likely open", { exact: true })
    .waitFor({ timeout: 7000 });
  await dashboard
    .getByText("Repeat request", { exact: true })
    .waitFor({ timeout: 7000 });
  assert.equal(await dashboard.locator("#detail .line .likely").count(), 1);
  assert.equal(
    await textColor(dashboard.locator(".item .pill")),
    "rgb(16, 121, 67)",
  );
  // A thread viewed within 12 seconds of a request is deliberately treated as a possible self-view.
  await page.waitForTimeout(12500);
  await page.evaluate((src) => {
    const container = document.createElement("div");
    container.innerHTML =
      '<div class="a3s">Thank you for your time.<img width="1" height="1" data-src="https://proxy.invalid/img#' +
      encodeURIComponent(src) +
      '"></div>';
    document.querySelector("main").append(container);
  }, pixel2);
  await page
    .locator(".qp-receipt")
    .filter({ hasText: "1 likely open" })
    .waitFor();
  await page
    .locator(".qp-receipt")
    .filter({ hasText: "1 likely open" })
    .click();
  assert.equal(
    await textColor(
      page.locator(".qp-receipt").filter({ hasText: "1 likely open" }),
    ),
    "rgb(16, 121, 67)",
  );
  await page.locator(".qp-launch").click();
  await page.waitForTimeout(700);
  if (process.env.GMAIL_FINAL)
    await page.screenshot({ path: process.env.GMAIL_FINAL });
  assert.equal(context.pages().length, pagesBefore);
  await page.keyboard.press("Escape");
  await page.locator(".qp-panel").waitFor({ state: "detached" });
  const sentMs = await bg.evaluate(
    async (id) => (await chrome.storage.local.get("m_" + id))["m_" + id].sent,
    mid.at(-1),
  );
  await page.evaluate((stamp) => {
    location.hash = "sent";
    const main = document.querySelector("main");
    main.replaceChildren();
    const table = document.createElement("table");
    table.style.cssText = "width:100%;border-collapse:collapse";
    const row = (subject, id, email) =>
      '<tr class="zA" style="border-bottom:1px solid #edeff3;height:42px"><td style="width:170px"><span email="' +
      email +
      '">To: ' +
      email.split("@")[0] +
      '</span></td><td><div class="y6"><span class="bog"><span data-thread-id="#thread-f:' +
      id +
      '" data-legacy-thread-id="18a1111111' +
      id +
      '">' +
      subject +
      '</span></span></div></td><td class="xW"><span title="' +
      new Date(stamp).toISOString() +
      '">' +
      new Date(stamp).toLocaleTimeString() +
      "</span></td></tr>";
    table.innerHTML =
      row("Review the proposal", "1234567", "alex@example.test") +
      row("Review the proposal", "2212234", "morgan@example.test") +
      row("Trip details", "3234245", "alex@example.test");
    table.addEventListener("click", () => (table.dataset.navigated = "yes"));
    main.append(table);
  }, sentMs);
  const openTag = page.locator(".qp-opens");
  await openTag.first().waitFor();
  assert.equal(await openTag.count(), 1);
  assert.equal(await openTag.textContent(), "1");
  assert.match(
    await openTag.getAttribute("aria-label"),
    /Quietpost · 1 likely open ·/,
  );
  assert.equal(
    await openTag.evaluate((b) => b.nextElementSibling.className),
    "bog",
  );
  await openTag.click();
  await page.locator(".qp-panel").waitFor();
  assert.equal(
    await page.locator("table").getAttribute("data-navigated"),
    null,
  );
  await page.waitForTimeout(650);
  if (process.env.GMAIL_ROWS)
    await page.screenshot({ path: process.env.GMAIL_ROWS });
  await page.keyboard.press("Escape");
  await page.evaluate(() => {
    location.hash = "inbox";
    document.querySelector("td.xW span").title = new Date(
      Date.now() + 86400000,
    ).toISOString();
    document.querySelector("td .bog span").textContent =
      "Updated thread subject";
  });
  await page.waitForTimeout(500);
  assert.equal(await openTag.count(), 1);
  await page.evaluate(() => document.querySelector("tr.zA").remove());
  await page.locator(".qp-opens").waitFor({ state: "detached" });
  console.log(
    "Verified row count, conversation mapping, click isolation and recycled list cleanup",
  );
  console.log(
    "Verified opt-out, draft restore, inline history, panel and proxied pixel",
  );
  console.log(
    "Verified likely opens and duplicate suppression on local Worker",
  );
  console.log(
    "Passed compose, keyboard, privacy, self-view, filtering, dashboard, settings, deletion",
  );
} finally {
  await context.close();
  for (const id of mid) await api("/messages/" + id, "DELETE");
}
