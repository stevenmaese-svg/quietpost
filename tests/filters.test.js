import test from "node:test";
import assert from "node:assert/strict";
import { signal } from "../worker/signals.js";
import {
  classify,
  summary,
  markBursts,
  shouldNotify,
  DAY,
  defaults,
} from "../extension/filter.js";

const event = (stamp, signal = "client", mid = "a") => ({
  stamp,
  signal,
  mid,
  sent: 0,
});
const classifyOne = (e, views = []) => classify({ events: [e], views })[0].type;
for (const [userAgent, category, verdict] of [
  ["Mozilla/5.0 (via ggpht.com GoogleImageProxy)", "google", "uncertain"],
  ["Mozilla/5.0", "sparse", "uncertain"],
  ["AppleMailPrivacyProtection", "privacy", "auto"],
  ["Mail/16", "mail", "uncertain"],
  [
    "Mozilla/5.0 Chrome/42.0.2311.135 Safari/537.36 Edge/12.246 Mozilla/5.0",
    "googlePrefetch",
    "auto",
  ],
  ["Mimecast", "scanner", "auto"],
  ["Proofpoint", "scanner", "auto"],
  ["LighthouseBot", "automated", "auto"],
  ["curl/7.0", "automated", "auto"],
  ["Mozilla/5.0 Firefox/125.0", "client", "likely"],
  ["ImageProxy/1.1", "relay", "uncertain"],
  ["Something Else", "unknown", "uncertain"],
]) {
  test("Request category " + userAgent, () => {
    const result = signal(new Headers({ "user-agent": userAgent }), "GET");
    assert.equal(result, category);
    assert.equal(classifyOne(event(60000, result)), verdict);
  });
}
test("Explicit preview and HEAD checks", () => {
  assert.equal(
    signal(
      new Headers({ "sec-purpose": "prefetch; anonymous-client-ip" }),
      "GET",
    ),
    "prefetch",
  );
  assert.equal(signal(new Headers(), "HEAD"), "head");
});
test("Timing boundaries, local views and duplicate suppression", () => {
  assert.equal(classifyOne(event(14999)), "uncertain");
  assert.equal(classifyOne(event(15000)), "likely");
  assert.equal(classifyOne(event(60000), [51000]), "self");
  assert.equal(classifyOne(event(60000), [75000]), "likely");
  const s = summary({
    events: [event(60000), event(61000), event(65000), event(95000)],
  });
  assert.deepEqual(
    s.all.map((e) => e.type),
    ["likely", "repeat", "repeat", "likely"],
  );
  assert.equal(s.likely.length, 2);
  assert.equal(summary({ events: [] }).status, "No signal");
});
test("Burst needs three different messages in the same five seconds", () => {
  const messages = ["a", "b", "c"].map((id, i) => ({
    events: [event(60000 + 2500 * i, "client", id)],
  }));
  messages[0].events.push(event(60001));
  markBursts(messages.slice(0, 2));
  assert.equal(summary(messages[0]).status, "Likely open");
  messages[1].events.push(event(92500, "client", "b"));
  markBursts(messages);
  assert.equal(summary(messages[0]).status, "Uncertain");
  assert.equal(summary(messages[2]).status, "Uncertain");
  assert.equal(summary(messages[1]).likely.length, 1);
});
test("Alert controls, cooldown and return after quiet period", () => {
  const e = { stamp: DAY * 10, type: "likely" };
  const check = (mode, last, prev, type = "likely") =>
    shouldNotify({ ...e, type }, prev, last, { ...defaults, alerts: mode });
  assert.equal(check("off"), false);
  assert.equal(check("likely"), true);
  assert.equal(check("likely", 0, null, "uncertain"), false);
  assert.equal(check("all", 0, null, "uncertain"), true);
  assert.equal(check("all", e.stamp - 60000), false);
  assert.equal(check("all", 0, null, "self"), false);
  assert.equal(check("return", 0, { stamp: DAY }), true);
  assert.equal(check("return", 0, { stamp: DAY * 9 }), false);
});
test("Uncertain and preloaded images cannot mask a later direct request", () => {
  for (const first of [
    "google",
    "unknown",
    "mail",
    "sparse",
    "privacy",
    "googlePrefetch",
    "scanner",
    "relay",
    "client",
  ]) {
    const result = summary({
      events: [event(18000), event(4000, first), event(24000)],
    });
    assert.equal(result.likely.length, 1);
    assert.equal(result.likely[0].stamp, 18000);
    assert.equal(result.all[2].type, "repeat");
  }
  const mixed = summary({
    events: [
      event(30000, "unknown"),
      event(31000, "unknown"),
      event(32000, "client"),
    ],
  });
  assert.deepEqual(
    mixed.all.map((e) => e.type),
    ["uncertain", "repeat", "likely"],
  );
});
test("Apple, unknown and Google proxy traffic stays uncertain even when delayed", () => {
  const events = ["mail", "unknown", "google"].map((s, i) =>
    event(80000 + i * 1000, s),
  );
  assert.deepEqual(
    summary({ events }).all.map((e) => e.type),
    ["uncertain", "uncertain", "uncertain"],
  );
});
test("Reply and expansion self-views carry their own explanations", () => {
  for (const [kind, text] of [
    ["reply", /reply/],
    ["expand", /expanded/],
  ]) {
    const result = summary({
      events: [event(55000)],
      views: [54000],
      viewKinds: { 54000: kind },
    }).all[0];
    assert.equal(result.type, "self");
    assert.match(result.why, text);
  }
});
import { reconcileEvents, responseTarget } from "../extension/filter.js";
test("Confirmed threads reconcile late quoted copies, leaving tentative matches alone", () => {
  const ms = ["1", "2", "3"].map((id, i) => ({
    id,
    scope: "one",
    sent: i,
    verifiedThreads: ["real"],
    events: [event(61000 - i * 500, "client", id)],
  }));
  reconcileEvents(ms);
  assert.deepEqual(
    ms.map((m) => summary(m).all[0].type),
    ["quoted", "quoted", "likely"],
  );
  ms[1].verifiedThreads = [];
  ms[1].threads = ["real"];
  ms.pop();
  reconcileEvents(ms);
  assert.deepEqual(
    ms.map((m) => summary(m).likely.length),
    [1, 1],
  );
  ms[1].verifiedThreads = ["real"];
  ms[1].scope = "two";
  reconcileEvents(ms);
  assert.equal(summary(ms[0]).likely.length, 1);
});
test("Google proxy needs an isolated, delayed request after a Gmail preload", () => {
  const m = { events: [event(62000, "google"), event(2000, "googlePrefetch")] };
  assert.equal(summary(m).likely.length, 1);
  m.views = [61000];
  assert.equal(summary(m).likely.length, 0);
  m.views = [];
  m.events.push(event(63000, "google"));
  assert.equal(summary(m).likely.length, 0);
  m.events = [event(1000, "googlePrefetch"), event(28000, "google")];
  assert.equal(summary(m).likely.length, 0);
});
test("Reply requires same account, verified thread, known sender and later time. Ambiguous bounces are skipped", () => {
  const obs = { scope: "one", sender: "other", thread: "thread", stamp: 9000 };
  const m = {
    sent: 1000,
    scope: "one",
    verifiedThreads: ["thread"],
    recipients: ["other"],
  };
  assert.equal(responseTarget([m], obs), m);
  for (const diff of [
    { scope: "two" },
    { thread: "guess" },
    { sender: "stranger" },
    { stamp: 1000 },
  ])
    assert.equal(responseTarget([m], { ...obs, ...diff }), undefined);
  const newer = { ...m, sent: 8000 };
  assert.equal(responseTarget([m, newer], obs), newer);
  assert.equal(responseTarget([m, newer], { ...obs, bounce: true }), undefined);
});
