// The socket carries no identifying data. Always read activity through the
// authenticated cursor API so dropped frames and restarts cannot lose rows.
export function liveUpdates(config, api, refresh) {
  let socket,
    connecting = false,
    retryAfter = 0,
    lastFrame = 0,
    timer;
  return async function connect() {
    if (socket || connecting || Date.now() < retryAfter) return;
    connecting = true;
    try {
      const { origin } = await config();
      const { ticket } = await api("/live-ticket", "POST");
      if (!ticket || !origin.startsWith("https://")) throw Error();
      const ws = new WebSocket(origin.replace(/^https:/, "wss:") + "/live", [
        "quietpost",
        ticket,
      ]);
      socket = ws;
      lastFrame = Date.now();
      ws.onmessage = ({ data }) => {
        lastFrame = Date.now();
        if (data === "refresh") {
          if (!timer)
            timer = setTimeout(() => {
              timer = null;
              refresh();
            }, 250);
        }
      };
      const pulse = setInterval(() => {
        if (Date.now() - lastFrame > 45000) ws.close();
        else if (ws.readyState === 1) ws.send("ping");
      }, 20000);
      ws.onclose = () => {
        clearInterval(pulse);
        socket = null;
        retryAfter = Date.now() + 10000;
      };
    } catch {
      retryAfter = Date.now() + 60000;
    } finally {
      connecting = false;
    }
  };
}
