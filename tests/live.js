// Run against a disposable local Wrangler instance, or set TEST_LIVE=1 to
// check the configured deployment. Only a synthetic random ID is touched.
import { readFileSync } from "node:fs";
import assert from "node:assert/strict";
const { origin, key } =
  process.env.TEST_LIVE === "1"
    ? JSON.parse(readFileSync("quietpost-pairing.json"))
    : {
        origin: process.env.TEST_LOCAL || "http://127.0.0.1:9887",
        key: process.env.TEST_KEY,
      };
const id = crypto.randomUUID().replaceAll("-", "");
const api = async (path, method = "POST") => {
  const res = await fetch(origin + path, {
    method,
    headers: { Authorization: "Bearer " + key },
    redirect: "error",
  });
  assert.equal(res.status, 200, path);
  return res.json();
};
let ws;
const wait = (kind) =>
  new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(Error("No " + kind)), 10000);
    ws.addEventListener(
      kind,
      (e) => {
        clearTimeout(timer);
        resolve(e.data);
      },
      { once: true },
    );
    ws.addEventListener(
      "error",
      () => {
        clearTimeout(timer);
        reject(Error("WebSocket failed"));
      },
      { once: true },
    );
  });
try {
  assert.equal(
    (await fetch(origin + "/live-ticket", { method: "POST" })).status,
    401,
  );
  const { ticket } = await api("/live-ticket");
  ws = new WebSocket(origin.replace(/^http/, "ws") + "/live", [
    "quietpost",
    ticket,
  ]);
  await wait("open");
  const pong = wait("message");
  ws.send("ping");
  assert.equal(await pong, "pong");
  await api("/prepare/" + id);
  const frame = wait("message");
  assert.equal((await fetch(origin + "/p/" + id + ".gif")).status, 200);
  assert.equal(await frame, "refresh");
  const { early } = await api("/messages/" + id);
  assert.equal(early.length, 1);
  assert.equal(early[0].mid, id);
  console.log(
    "Verified ticket, heartbeat, refresh-only live signal and recovery of a pre-confirmation request",
  );
} finally {
  ws?.close();
  await api("/messages/" + id, "DELETE");
}
