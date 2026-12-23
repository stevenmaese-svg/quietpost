import {
  validatePair,
  workerAccess,
  ownPixelRule,
  verifyWorker,
} from "./pairing.js";
const db = chrome.storage.local;
const trusted = db.setAccessLevel({ accessLevel: "TRUSTED_CONTEXTS" });
async function stored() {
  await trusted;
  return validatePair((await db.get("connection")).connection);
}
const allowed = (origin) => chrome.permissions.contains(workerAccess(origin));
export async function connection() {
  const pair = await stored();
  return pair && (await allowed(pair.origin)) ? pair : null;
}
export async function pairWorker(value) {
  const pair = validatePair(value);
  if (!pair) return { error: "invalid" };
  const existing = await stored();
  if (existing && existing.origin !== pair.origin)
    return { error: "different" };
  if (!(await allowed(pair.origin))) return { error: "permission" };
  const error = await verifyWorker(pair);
  if (error) return { error };
  await chrome.declarativeNetRequest.updateDynamicRules({
    removeRuleIds: [1],
    addRules: [ownPixelRule(pair.origin)],
  });
  await db.set({ connection: pair, problem: false, lastSync: Date.now() });
  return { ok: true };
}
