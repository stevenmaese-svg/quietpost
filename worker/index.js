import { feed, issue, verify } from "./feed.js";
export { QuietpostFeed } from "./feed.js";
import { signal } from "./signals.js";

const DAY = 86400000;
const gif = Uint8Array.from(
  atob("R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7"),
  (c) => c.charCodeAt(0),
);
const noCache = {
  "Cache-Control": "private, no-store, max-age=0",
  "X-Content-Type-Options": "nosniff",
};
function json(data, status = 200) {
  return Response.json(data, { status, headers: noCache });
}

async function serve(req, env, ctx) {
  const url = new URL(req.url);
  const db = env.DB,
    now = Date.now();
  const pixel = /^\/p\/([0-9a-f]{32})\.gif$/.exec(url.pathname);
  if (pixel && ["GET", "HEAD"].includes(req.method)) {
    const kind = signal(req.headers, req.method);
    // Keep identical responses for missing and existing IDs. Limit replay per message.
    try {
      const result = await db
        .prepare(
          "INSERT INTO events(mid,stamp,signal) SELECT id,?,? FROM messages WHERE id=? AND expires>? AND (SELECT COUNT(*) FROM events WHERE mid=messages.id)<CASE WHEN sent IS NULL THEN 20 ELSE 500 END",
        )
        .bind(now, kind, pixel[1], now)
        .run();
      if (env.FEED && result.meta?.changes)
        ctx.waitUntil(
          feed(env)
            .fetch("https://internal/", { method: "POST" })
            .catch(() => {}),
        );
    } catch {
      /* Never reveal record state to a visitor. */
    }
    return new Response(req.method === "HEAD" ? null : gif.slice(), {
      headers: {
        ...noCache,
        "Content-Type": "image/gif",
        "Cross-Origin-Resource-Policy": "cross-origin",
      },
    });
  }
  if (
    url.pathname === "/live" &&
    req.method === "GET" &&
    env.FEED &&
    env.OWNER_KEY?.length >= 40
  ) {
    const [protocol, ticket] = (
      req.headers.get("Sec-WebSocket-Protocol") || ""
    ).split(/,\s*/);
    if (
      req.headers.get("Upgrade")?.toLowerCase() !== "websocket" ||
      protocol !== "quietpost" ||
      !(await verify(env.OWNER_KEY, ticket, now))
    )
      return json({ error: "Unauthorized" }, 401);
    return feed(env).fetch("https://internal/", {
      headers: { Upgrade: "websocket", "Sec-WebSocket-Protocol": "quietpost" },
    });
  }
  if (
    !env.OWNER_KEY ||
    env.OWNER_KEY.length < 40 ||
    req.headers.get("authorization") !== "Bearer " + env.OWNER_KEY
  )
    return json({ error: "Unauthorized" }, 401);
  if (url.pathname === "/ready" && req.method === "GET") {
    await db.prepare("SELECT id FROM messages LIMIT 1").first();
    return json({ ready: true });
  }
  if (url.pathname === "/live-ticket" && req.method === "POST" && env.FEED)
    return json({ ticket: await issue(env.OWNER_KEY, now) });
  const reserve = /^\/prepare\/([a-f0-9]{32})$/.exec(url.pathname);
  if (reserve && req.method === "POST") {
    await db
      .prepare(
        "INSERT OR IGNORE INTO messages(id,created,sent,expires) VALUES(?,?,NULL,?)",
      )
      .bind(reserve[1], now, now + 300000)
      .run();
    return json({ ok: true });
  }
  const target = /^\/messages\/([a-f0-9]{32})$/.exec(url.pathname);
  if (target && req.method === "POST") {
    await db
      .prepare(
        "DELETE FROM messages WHERE id=? AND sent IS NULL AND expires<=?",
      )
      .bind(target[1], now)
      .run();
    await db
      .prepare(
        "INSERT INTO messages(id,created,sent,expires) VALUES(?,?,?,?) ON CONFLICT(id) DO UPDATE SET sent=excluded.sent,expires=excluded.expires WHERE messages.sent IS NULL",
      )
      .bind(target[1], now, now, now + 30 * DAY)
      .run();
    // A different message may have advanced the global cursor while this
    // send was pending. Replay its early rows even on an idempotent retry.
    const { results: early } = await db
      .prepare(
        "SELECT e.seq,e.mid,e.stamp,e.signal,m.sent FROM events e JOIN messages m ON m.id=e.mid WHERE e.mid=? AND e.stamp<=m.sent AND m.expires>? ORDER BY e.seq LIMIT 20",
      )
      .bind(target[1], now)
      .all();
    return json({ ok: true, early });
  }
  if (target && req.method === "DELETE") {
    await db.prepare("DELETE FROM messages WHERE id=?").bind(target[1]).run();
    return json({ ok: true });
  }
  if (url.pathname === "/events" && req.method === "GET") {
    const after = Number(url.searchParams.get("after") || 0);
    if (!Number.isSafeInteger(after) || after < 0)
      return json({ error: "Bad cursor" }, 400);
    const { results } = await db
      .prepare(
        "SELECT e.seq,e.mid,e.stamp,e.signal,m.sent FROM events e JOIN messages m ON m.id=e.mid WHERE m.sent IS NOT NULL AND e.seq>? AND m.expires>? ORDER BY e.seq LIMIT 250",
      )
      .bind(after, now)
      .all();
    return json({ events: results });
  }
  return json({ error: "Unknown operation" }, 404);
}
export default {
  async fetch(req, env, ctx) {
    try {
      return await serve(req, env, ctx);
    } catch {
      return json({ error: "Service unavailable" }, 503);
    }
  },
  async scheduled(_, env) {
    await env.DB.prepare("DELETE FROM messages WHERE expires<=?")
      .bind(Date.now())
      .run();
  },
};
