// Both the picker and service worker validate the complete origin before any
// permission request or authenticated fetch. Never follow a redirect with a key.
export function validatePair(value) {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const { origin, key } = value;
  if (
    typeof origin !== "string" ||
    !/^https:\/\/[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.workers\.dev$/.test(
      origin,
    ) ||
    typeof key !== "string" ||
    !/^[0-9a-f]{64}$/.test(key)
  )
    return null;
  return { origin, key };
}
export const workerAccess = (origin) => ({ origins: [origin + "/*"] });
export const ownPixelRule = (origin) => ({
  id: 1,
  priority: 1,
  action: { type: "block" },
  condition: {
    initiatorDomains: ["mail.google.com"],
    urlFilter: "|" + origin + "/p/",
    resourceTypes: ["image"],
  },
});
export async function verifyWorker({ origin, key }, request = fetch) {
  try {
    const response = await request(origin + "/ready", {
      method: "GET",
      headers: { Authorization: "Bearer " + key },
      credentials: "omit",
      cache: "no-store",
      referrerPolicy: "no-referrer",
      redirect: "error",
      signal: AbortSignal.timeout(10000),
    });
    if (response.status === 401 || response.status === 403) return "denied";
    if (response.ok && (await response.json()).ready === true) return null;
  } catch {}
  return "unavailable";
}
