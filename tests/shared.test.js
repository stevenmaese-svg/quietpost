import assert from "node:assert/strict";
import test from "node:test";
import { generateKeyPairSync, createHash } from "node:crypto";
import {
  sharedManifest,
  projectNumber,
  releaseConfig,
} from "../scripts/shared.js";
import { GMAIL_SCOPE, readGmail } from "../extension/gmail-api.js";
const key = generateKeyPairSync("rsa", {
  modulusLength: 2048,
}).publicKey.export({ type: "spki", format: "der" });
const extensionId = createHash("sha256")
  .update(key)
  .digest("hex")
  .slice(0, 32)
  .replace(/./g, (c) => String.fromCharCode(97 + parseInt(c, 16)));
const info = {
  clientId: projectNumber + "-testonlyquietpost.apps.googleusercontent.com",
  extensionId,
  publicKey: key.toString("base64"),
};
test("Shared builds request metadata only with optional Gmail host permission", () => {
  for (const mode of ["store", "beta"]) {
    const result = sharedManifest(info, mode);
    assert.equal(result.extensionId, extensionId);
    assert.equal(
      result.manifest.key,
      mode === "store" ? undefined : info.publicKey,
    );
    assert.deepEqual(result.manifest.oauth2, {
      client_id: info.clientId,
      scopes: [GMAIL_SCOPE],
    });
    assert.deepEqual(result.manifest.host_permissions, [
      "https://mail.google.com/*",
    ]);
    assert.deepEqual(result.manifest.optional_host_permissions, [
      "https://*.workers.dev/*",
      "https://gmail.googleapis.com/*",
    ]);
    assert.ok(result.manifest.permissions.includes("identity"));
  }
  assert.equal(releaseConfig().manifest.oauth2, undefined);
});
test("Shared builds reject other projects, credential files, bad extension IDs and key mismatches", () => {
  for (const bad of [
    { clientId: "123456789012-foreignclient.apps.googleusercontent.com" },
    { clientId: "bad" },
    { secret: "no" },
    { extensionId: "a".repeat(32) },
    { publicKey: "no" },
    { extensionId: "z".repeat(32) },
  ])
    assert.throws(() => sharedManifest({ ...info, ...bad }, "store"));
  assert.throws(() => sharedManifest({ ...info, publicKey: null }, "beta"));
});
test("Chrome consent failures stay local and never send an API request", async () => {
  for (const [msg, code] of [
    ["The user did not approve access", "cancelled"],
    ["User not signed in", "signin"],
    ["test sensitive details", "auth"],
    ["", "scope"],
  ]) {
    let calls = 0;
    await assert.rejects(
      readGmail({
        identity: {
          getAuthToken: async () => {
            if (msg) throw Error(msg);
            return { token: "test", grantedScopes: [] };
          },
        },
        request: async () => {
          calls++;
        },
        records: [],
        scope: "owner@example.test",
        signal: new AbortController().signal,
      }),
      (e) => e.message === code,
    );
    assert.equal(calls, 0);
  }
});
