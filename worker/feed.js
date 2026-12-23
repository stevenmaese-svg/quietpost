// A short-lived handshake credential keeps the owner key out of URLs and the
// WebSocket protocol. Only the authenticated HTTP route may issue tickets.
const encoder = new TextEncoder();
async function signingKey(secret) {
  return crypto.subtle.importKey(
    "raw",
    encoder.encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign", "verify"],
  );
}
export async function issue(secret, now) {
  const prefix = "qp." + (now + 30000) + "." + crypto.randomUUID();
  const signature = await crypto.subtle.sign(
    "HMAC",
    await signingKey(secret),
    encoder.encode(prefix),
  );
  return (
    prefix +
    "." +
    Array.from(new Uint8Array(signature), (b) =>
      b.toString(16).padStart(2, "0"),
    ).join("")
  );
}
export async function verify(secret, ticket, now) {
  const parts = /^(qp\.(\d{13})\.[a-f0-9-]{36})\.([a-f0-9]{64})$/.exec(
    ticket || "",
  );
  if (!parts || Number(parts[2]) <= now || Number(parts[2]) > now + 30000)
    return false;
  const bytes = Uint8Array.from(parts[3].match(/../g), (s) => parseInt(s, 16));
  return crypto.subtle.verify(
    "HMAC",
    await signingKey(secret),
    bytes,
    encoder.encode(parts[1]),
  );
}
export function feed(env) {
  return env.FEED.get(env.FEED.idFromName("owner"));
}
// Internal binding only. No application storage and no event payloads.
export class QuietpostFeed {
  constructor(ctx) {
    this.ctx = ctx;
    ctx.setWebSocketAutoResponse(
      new WebSocketRequestResponsePair("ping", "pong"),
    );
  }
  async fetch(req) {
    if (req.method === "POST") {
      for (const socket of this.ctx.getWebSockets()) {
        try {
          socket.send("refresh");
        } catch {
          /* client disconnected */
        }
      }
      return new Response(null, { status: 204 });
    }
    const [client, server] = Object.values(new WebSocketPair());
    this.ctx.acceptWebSocket(server);
    return new Response(null, {
      status: 101,
      webSocket: client,
      headers: { "Sec-WebSocket-Protocol": "quietpost" },
    });
  }
  webSocketMessage(ws) {
    ws.close(1008, "Unexpected frame");
  }
  webSocketClose(ws, code, reason) {
    if (ws.readyState < 2) ws.close(code, reason);
  }
}
