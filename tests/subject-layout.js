import assert from "node:assert/strict";
import { chromium } from "playwright";

// Gmail has a hidden subject in the sender cell and a clipped flex strip in
// the subject cell. Recreate both, without accessing any actual messages.
const browser = await chromium.launch();
try {
  const page = await browser.newPage({ deviceScaleFactor: 2 });
  const samples = [
    ["Alex", "Review the proposal", 1],
    ["Sam", "Revised agenda", 0],
    ["Taylor", "Project updates", 19],
    ["Jordan", "Trip details", null],
  ];
  await page.setContent(`<!doctype html>
    <style>
      body {margin:0;font:14px Arial;color:#202124}
      table,tbody {display:block;width:520px;border-collapse:collapse}
      tr {display:flex;align-items:center;height:40px;background:#f2f6fc;box-shadow:inset 0 -1px #dde3ea}
      td {display:flex;padding:0;align-items:center}
      .yX {padding:0 32px 0 16px;flex:0 0 168px}
      .afn {display:none}
      .a4W {flex:1 1 auto;min-width:0}
      .xS {flex:1 1 auto;overflow:hidden}
      .xT,.y6 {display:flex;overflow:hidden;align-items:center}
      .bog {overflow:hidden;white-space:nowrap;text-overflow:ellipsis}
      .xW {padding-right:16px;font-size:12px;color:#5f6368}
      .other {flex:none;width:13px;margin-right:6px;background:#9969ea;color:white;text-align:center}
    </style>
    <table>${samples
      .map(([name, subject], i) => {
        const copy = `<span data-thread-id="thread-f:123456${i}" data-legacy-thread-id="18a1111111123456${i}">${subject}</span>`;
        return `<tr class="zA"><td class="yX"><div class="afn">${copy}</div>To: ${name}</td>
        <td class="a4W"><div class="xS"><div class="xT"><div class="y6"><span class="bog">${copy}</span></div></div></div></td>
        <td class="xW">9:3${7 - i} PM</td></tr>`;
      })
      .join("")}</table>`);
  await page.addStyleTag({ path: "extension/theme.css" });
  await page.addStyleTag({ path: "extension/gmail.css" });
  await page.addScriptTag({ path: "extension/rows.js" });
  await page.evaluate((samples) => {
    const rows = (window.messages = samples
      .map(([, subject, count], i) => ({
        id: String(i),
        threads: ["thread-f:123456" + i],
        subject,
        count,
        uncertain: 0,
      }))
      .filter((r) => r.count !== null));
    window.tracker = QuietpostRows.start(
      async () => ({ rows }),
      () => {},
    );
  }, samples);
  const badges = page.locator(".a4W > .qp-opens");
  assert.deepEqual(await badges.allTextContents(), ["1", "0", "19"]);
  const colors = () =>
    badges.evaluateAll((nodes) =>
      nodes.map((node) => getComputedStyle(node).backgroundColor),
    );
  const green = "rgb(16, 121, 67)",
    red = "rgb(199, 51, 62)",
    blue = "rgb(25, 99, 210)";
  assert.deepEqual(await colors(), [green, red, blue]);
  assert.equal(await page.locator(".afn .qp-opens").count(), 0);
  assert.match(await badges.nth(1).getAttribute("title"), /0 likely opens/);
  if (process.env.SUBJECT_PREVIEW)
    await page
      .locator("table")
      .screenshot({ path: process.env.SUBJECT_PREVIEW });
  await page.evaluate(() => {
    for (const strip of document.querySelectorAll(".xS")) {
      const fresh = strip.cloneNode(true);
      fresh
        .querySelector(".xT")
        .insertAdjacentHTML("afterbegin", '<span class="other">1</span>');
      strip.replaceWith(fresh);
    }
    document.querySelector("table tbody").style.width = "317px";
    tracker.syncRows();
    tracker.syncRows();
  });
  assert.equal(await page.locator(".qp-opens").count(), 3);
  for (const b of await badges.all()) {
    const [width, remaining, gap, hit] = await b.evaluate((el) => {
      const box = el.getBoundingClientRect();
      const strip = el.nextElementSibling;
      return [
        box.width,
        strip.querySelector(".bog").clientWidth,
        strip.getBoundingClientRect().left - box.right,
        document.elementFromPoint(
          box.x + box.width / 2,
          box.y + box.height / 2,
        ) === el,
      ];
    });
    assert.ok(
      width >= 14 && remaining > 0 && gap === 5 && hit,
      JSON.stringify({ width, remaining, gap, hit }),
    );
  }
  // Re-use the same nodes as updated results arrive, including the 1-to-2 boundary.
  await page.evaluate(async () => {
    window.messages[0].count = 2;
    window.messages[1].count = 1;
    window.messages[2].count = 0;
    window.messages[2].uncertain = 1;
    await window.tracker.load();
  });
  assert.deepEqual(await badges.allTextContents(), ["2", "1", "0"]);
  assert.deepEqual(await colors(), [blue, green, red]);
  await page.evaluate(async () => {
    window.messages[2].status = "Sync pending";
    await window.tracker.load();
  });
  assert.equal(await badges.last().textContent(), "…");
  assert.equal((await colors())[2], "rgb(233, 236, 241)");
  console.log(
    "Verified visible subject counts, untracked rows and split view with another tracker",
  );
} finally {
  await browser.close();
}
