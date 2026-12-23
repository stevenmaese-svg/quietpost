// Launch the actual release ZIP in a temporary Chrome profile. No Google calls.
import { chromium } from "playwright";
import { execFileSync } from "node:child_process";
import { join, resolve } from "node:path";
import { tmpdir } from "node:os";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import assert from "node:assert/strict";
const version = JSON.parse(readFileSync("package.json")).version;
const mode = process.argv[2] || "beta";
if (!["store", "beta"].includes(mode)) throw Error("Expected store or beta.");
const dir = mkdtempSync(join(tmpdir(), "qp-shared-"));
let ctx;
try {
  const info = JSON.parse(readFileSync("scripts/" + mode + "-oauth.json"));
  execFileSync("unzip", [
    "-q",
    resolve("dist/Quietpost-" + version + "-" + mode + ".zip"),
    "-d",
    dir,
  ]);
  const manifest = JSON.parse(readFileSync(join(dir, "manifest.json")));
  assert.equal(manifest.oauth2.client_id, info.clientId);
  ctx = await chromium.launchPersistentContext("", {
    channel: "chromium",
    headless: true,
    args: ["--disable-extensions-except=" + dir, "--load-extension=" + dir],
  });
  const worker =
    ctx.serviceWorkers()[0] ||
    (await ctx.waitForEvent("serviceworker", { timeout: 8000 }));
  const id = new URL(worker.url()).hostname;
  assert.equal(id === info.extensionId, mode === "beta");
  const scope = "owner@example.test";
  await worker.evaluate(
    (scope) => chrome.storage.local.set({ accounts: [scope] }),
    scope,
  );
  const page = await ctx.newPage();
  page.setDefaultTimeout(4500);
  await page.goto(
    "chrome-extension://" +
      id +
      "/activity.html#gmail=" +
      encodeURIComponent(scope),
  );
  await page.locator("#mailShared").waitFor();
  assert.equal(await page.locator("#mailConnect").isVisible(), mode === "beta");
  assert.equal(await page.locator("#mailSetup").isVisible(), false);
  assert.match(
    await page.locator("#mailShared").innerText(),
    mode === "beta" ? /Vibeformance/ : /extension ID/,
  );
  assert.equal(
    await worker.evaluate(
      async () => !!(await chrome.storage.local.get("mailbox")).mailbox,
    ),
    false,
  );
  assert.equal(
    await worker.evaluate(() =>
      chrome.permissions.contains({
        origins: ["https://gmail.googleapis.com/*"],
      }),
    ),
    false,
  );
  assert.equal(
    await worker.evaluate(
      async () => !!(await chrome.alarms.get("gmailMetadata")),
    ),
    false,
  );
  if (mode === "store") {
    const result = await page.evaluate(
      (scope) => chrome.runtime.sendMessage({ op: "gmailConnect", scope }),
      scope,
    );
    assert.equal(result.error, "setup");
  }
  console.log(
    "Verified " +
      mode +
      " package, ID guard, no automatic auth, no Gmail grant or sync alarm.",
  );
} finally {
  await ctx?.close();
  rmSync(dir, { recursive: true, force: true });
}
