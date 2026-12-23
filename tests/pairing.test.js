import test from "node:test";
import assert from "node:assert/strict";
import {
  validatePair,
  verifyWorker,
  ownPixelRule,
  workerAccess,
} from "../extension/pairing.js";
const origin = "https://quietpost-demo.example.workers.dev",
  key = "a".repeat(64);
test("Only an exact production Worker origin and a 256-bit key qualify", () => {
  assert.deepEqual(validatePair({ origin, key, untrusted: true }), {
    origin,
    key,
  });
  for (const bad of [
    null,
    {},
    [],
    true,
    { origin, key: "a".repeat(63) },
    { origin, key: key + " " },
    { origin, key: [key] },
  ])
    assert.equal(validatePair(bad), null);
  for (const bad of [
    "https://evil.example",
    "http://a.b.workers.dev",
    origin + "@evil.com",
    origin + ".com",
    origin + "/",
    origin + "?q",
    origin + "#x",
    origin + ":443",
    "https://*.b.workers.dev",
    "https://a.b.c.workers.dev",
    "https://a.-b.workers.dev",
    "https://a-.b.workers.dev",
    "https://a.b.workers.dev\n",
  ])
    assert.equal(validatePair({ origin: bad, key }), null, bad);
});
test("Grant one host and block only direct Gmail image requests for its pixel path", () => {
  assert.deepEqual(workerAccess(origin), { origins: [origin + "/*"] });
  const rule = ownPixelRule(origin);
  assert.equal(rule.action.type, "block");
  assert.deepEqual(rule.condition, {
    initiatorDomains: ["mail.google.com"],
    urlFilter: "|" + origin + "/p/",
    resourceTypes: ["image"],
  });
});
test("Reject inaccessible Workers, wrong secrets, malformed health checks and redirects", async () => {
  for (const [response, error] of [
    [new Response("no", { status: 401 }), "denied"],
    [Response.redirect("https://example.test"), "unavailable"],
    [Response.json({ ready: 1 }), "unavailable"],
    [Response.json({ ready: true }), null],
  ]) {
    let request;
    const result = await verifyWorker({ origin, key }, async (...args) => {
      request = args;
      return response;
    });
    assert.equal(request[0], origin + "/ready");
    assert.equal(request[1].redirect, "error");
    assert.equal(request[1].headers.Authorization, "Bearer " + key);
    assert.equal(request[1].credentials, "omit");
    assert.equal(result, error);
  }
});
