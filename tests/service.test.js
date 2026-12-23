import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import worker from "../worker/index.js";
function setup() {
  const db = new DatabaseSync(":memory:");
  db.exec(readFileSync("worker/schema.sql", "utf8"));
  const env = {
    OWNER_KEY: "x".repeat(64),
    DB: {
      prepare(sql) {
        const stmt = db.prepare(sql);
        let params = [];
        return {
          bind(...args) {
            params = args;
            return this;
          },
          run: () => stmt.run(...params),
          all: () => ({ results: stmt.all(...params) }),
          first: () => stmt.get(...params),
        };
      },
    },
  };
  const request = (url, method = "GET", auth = false) =>
    worker.fetch(
      new Request("https://test.invalid" + url, {
        method,
        headers: {
          ...(auth ? { Authorization: "Bearer " + env.OWNER_KEY } : {}),
          "User-Agent": "Mystery Agent",
          "CF-Connecting-IP": "192.0.2.55",
        },
      }),
      env,
    );
  return { db, env, request };
}
const id = "a".repeat(32),
  path = "/messages/" + id,
  pixel = "/p/" + id + ".gif";
test("Authentication, no arbitrary writes, cursor, minimal fields, deletion", async () => {
  const { db, request } = setup();
  for (const method of ["DELETE", "POST"])
    assert.equal((await request(path, method)).status, 401);
  assert.equal((await request("/events")).status, 401);
  assert.equal((await request(pixel)).status, 200);
  assert.equal(db.prepare("SELECT count(*) AS n FROM events").get().n, 0);
  for (let i = 0; i < 2; i++)
    assert.equal((await request(path, "POST", true)).status, 200);
  await request(pixel);
  await request(pixel, "HEAD");
  assert.equal((await request("/events?after=-1", "GET", true)).status, 400);
  const data = await (await request("/events?after=1", "GET", true)).json();
  assert.equal(data.events.length, 1);
  assert.equal(data.events[0].signal, "head");
  assert.deepEqual(Object.keys(data.events[0]).sort(), [
    "mid",
    "sent",
    "seq",
    "signal",
    "stamp",
  ]);
  const rows = JSON.stringify(db.prepare("SELECT * FROM events").all());
  assert.ok(!rows.includes("192.0.2.55") && !rows.includes("Mystery Agent"));
  assert.equal((await request(path, "DELETE", true)).status, 200);
  await request(pixel);
  assert.equal(db.prepare("SELECT count(*) AS n FROM events").get().n, 0);
});
test("Replay cap, expiration, scheduled purge and cascade", async () => {
  const { db, request, env } = setup();
  await request(path, "POST", true);
  for (let i = 0; i < 502; i++) await request(pixel);
  assert.equal(db.prepare("SELECT count(*) AS n FROM events").get().n, 500);
  db.exec("UPDATE messages SET expires=0");
  const { events } = await (await request("/events", "GET", true)).json();
  assert.equal(events.length, 0);
  await worker.scheduled(null, env);
  assert.equal(db.prepare("SELECT count(*) AS n FROM events").get().n, 0);
  assert.equal(db.prepare("SELECT count(*) AS n FROM messages").get().n, 0);
});

test("Only authenticated reservations recover early events and never leak pending history", async () => {
  const { db, request } = setup();
  const prep = "/prepare/" + id;
  assert.equal((await request(prep, "POST")).status, 401);
  await request(prep, "POST", true);
  await request(pixel);
  const later = "b".repeat(32);
  await request("/messages/" + later, "POST", true);
  await request("/p/" + later + ".gif");
  const { events } = await (await request("/events", "GET", true)).json();
  assert.deepEqual(
    events.map((e) => e.mid),
    [later],
  );
  for (let i = 0; i < 2; i++) {
    const { early } = await (await request(path, "POST", true)).json();
    assert.equal(early.length, 1);
    assert.ok(early[0].seq < events[0].seq);
    assert.equal(early[0].mid, id);
  }
  await request(path, "DELETE", true);
  await request(prep, "POST", true);
  for (let i = 0; i < 25; i++) await request(pixel);
  assert.equal(
    db.prepare("SELECT COUNT(*) n FROM events WHERE mid=?").get(id).n,
    20,
  );
  db.prepare("UPDATE messages SET expires=0 WHERE id=?").run(id);
  assert.deepEqual(
    (await (await request(path, "POST", true)).json()).early,
    [],
  );
});
test("Live tickets require owner authorization, expire and are bound to this deployment", async () => {
  const { env, request } = setup();
  env.FEED = {};
  const { verify } = await import("../worker/feed.js");
  assert.equal((await request("/live-ticket", "POST")).status, 401);
  const { ticket } = await (await request("/live-ticket", "POST", true)).json();
  assert.equal(await verify(env.OWNER_KEY, ticket, Date.now()), true);
  assert.equal(await verify(env.OWNER_KEY, ticket, Date.now() + 31000), false);
  assert.equal(await verify("other", ticket, Date.now()), false);
  assert.equal((await request("/live")).status, 401);
});
