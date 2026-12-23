import { oauthState } from "./oauth.js";
import {
  GmailError,
  GMAIL_HOST,
  GMAIL_SCOPE,
  readGmail,
  plan,
} from "./gmail-api.js";
import { DAY } from "./filter.js";

const alarm = "gmailMetadata";
const permissions = { origins: [GMAIL_HOST] };
const records = (state) =>
  Object.entries(state)
    .filter(([k]) => k.startsWith("m_"))
    .map(([, v]) => v);
const retryable = new Set(["offline", "quota"]);
export function gmailSync(chrome, serialize) {
  const db = chrome.storage.local;
  let active = null;
  const manifest = chrome.runtime.getManifest();
  const configured =
    oauthState(chrome.runtime).configured &&
    manifest.oauth2.scopes?.length === 1 &&
    manifest.oauth2.scopes[0] === GMAIL_SCOPE;
  async function schedule() {
    const { mailbox } = await db.get("mailbox");
    if (
      !mailbox ||
      !configured ||
      (mailbox.error && !retryable.has(mailbox.error))
    ) {
      await chrome.alarms.clear(alarm);
    } else if (!(await chrome.alarms.get(alarm))) {
      await chrome.alarms.create(alarm, { periodInMinutes: 5 });
    }
  }
  async function clearAccess() {
    if (!configured) return;
    await chrome.identity.clearAllCachedAuthTokens().catch(() => {});
    await chrome.permissions.remove(permissions).catch(() => {});
  }
  async function disconnect(scope) {
    if (active) {
      if (active.scope !== scope) return { error: "account" };
      active.controller.abort();
    }
    return serialize(async () => {
      const state = await db.get(null);
      if (state.mailbox && state.mailbox.scope !== scope)
        return { error: "account" };
      const changes = {};
      for (const m of records(state)) {
        if (m.scope !== scope || !m.gmail) continue;
        delete m.gmail;
        changes["m_" + m.id] = m;
      }
      await db.set(changes);
      await db.remove("mailbox");
      await chrome.alarms.clear(alarm);
      await clearAccess();
      return { ok: true };
    });
  }
  async function run(scope, interactive = false, automatic = false) {
    if (!configured) return { error: "setup" };
    if (active) return { error: "busy" };
    const task = { scope, controller: new AbortController() };
    active = task;
    try {
      const state = await db.get(null),
        previous = state.mailbox;
      if (
        !(state.accounts || []).includes(scope) ||
        (previous && previous.scope !== scope)
      )
        return { error: "account" };
      if (!interactive && !previous) return { error: "off" };
      if (automatic && previous.error && !retryable.has(previous.error))
        return { error: previous.error };
      const batch = records(state).filter(
        (m) => m.scope === scope && Date.now() - m.sent < 30 * DAY,
      );
      if (automatic && !plan(batch, scope, Date.now()).total)
        return { ok: true };
      if (!(await chrome.permissions.contains(permissions)))
        throw new GmailError("permission");
      const result = await readGmail({
        identity: chrome.identity,
        scope,
        interactive,
        records: batch,
        signal: AbortSignal.any([
          task.controller.signal,
          AbortSignal.timeout(interactive ? 240000 : 45000),
        ]),
      });
      // Do not block track/undo, local views or pixel refresh during Google I/O.
      // Merge into current storage only after rechecking account and message IDs.
      return await serialize(async () => {
        const current = await db.get(null);
        if (task.controller.signal.aborted) return { error: "off" };
        const { updates, ...stats } = result;
        const changes = { mailbox: { scope, ...stats, lastSync: Date.now() } };
        for (const { id, ...facts } of updates) {
          const m = current["m_" + id];
          if (
            !m ||
            m.scope !== scope ||
            m.messageId !== facts.source ||
            Date.now() - m.sent >= 30 * DAY
          )
            continue;
          m.gmail = facts;
          changes["m_" + id] = m;
        }
        await db.set(changes);
        return { ok: true };
      });
    } catch (e) {
      const error = e instanceof GmailError ? e.message : "offline";
      await serialize(async () => {
        const { mailbox } = await db.get("mailbox");
        if (!mailbox && interactive) await clearAccess();
        if (!task.controller.signal.aborted && mailbox?.scope === scope)
          await db.set({ mailbox: { ...mailbox, error } });
      });
      return { error };
    } finally {
      active = null;
      await schedule();
    }
  }
  async function tick() {
    const { mailbox } = await db.get("mailbox");
    if (mailbox) await run(mailbox.scope, false, true);
  }
  chrome.alarms.onAlarm.addListener((a) => {
    if (a.name === alarm) tick().catch(() => {});
  });
  chrome.runtime.onStartup.addListener(() =>
    schedule()
      .then(tick)
      .catch(() => {}),
  );
  chrome.runtime.onInstalled.addListener(async () => {
    try {
      const { mailbox } = await db.get("mailbox");
      if (!configured && mailbox) await disconnect(mailbox.scope);
      else await schedule();
    } catch {
      /* Retry scheduling at next startup. */
    }
  });
  return (op, scope) =>
    op === "gmailDisconnect"
      ? disconnect(scope)
      : run(scope, op === "gmailConnect");
}
