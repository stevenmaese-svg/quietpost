import { connection, pairWorker } from "./connection.js";
import { gmailSync } from "./gmail-sync.js";
import { liveUpdates } from "./live.js";
import {
  DAY,
  defaults,
  summary,
  shouldNotify,
  reconcileEvents,
  responseTarget,
  withGmail,
} from "./filter.js";
const storage = chrome.storage.local;
const valid = (id) => typeof id === "string" && /^[a-f0-9]{32}$/.test(id);
let queue = Promise.resolve();
function serialize(task) {
  const result = queue.then(task, task);
  queue = result.catch(() => {});
  return result;
}
async function api(path, method = "GET") {
  const { origin, key } = await connection();
  const response = await fetch(origin + path, {
    method,
    headers: { Authorization: "Bearer " + key },
    credentials: "omit",
    cache: "no-store",
    redirect: "error",
    referrerPolicy: "no-referrer",
    signal: AbortSignal.timeout(8000),
  });
  if (!response.ok) throw Error("Server returned " + response.status);
  return response.json();
}
const mailboxAction = gmailSync(chrome, serialize);
const live = liveUpdates(connection, api, () => serialize(poll));
let alertTimer;
function scheduleAlert() {
  if (!alertTimer)
    alertTimer = setTimeout(() => {
      alertTimer = null;
      serialize(poll);
    }, 15500);
}
const read = async (key) => (await storage.get(key))[key];
const save = async (m) => storage.set({ ["m_" + m.id]: m });
async function activate(m) {
  try {
    const { early = [] } = await api("/messages/" + m.id, "POST");
    for (const e of early)
      if (e.mid === m.id && !m.events.some((old) => old.seq === e.seq))
        m.events.push(e);
    live();
    m.pending = false;
    await save(m);
  } catch {
    /* Retried by sync. */
  }
}
async function recheck(group, prefs) {
  reconcileEvents(group);
  for (const m of group) {
    if (
      m.alertSeq &&
      !summary(m).all.some(
        (e) => e.seq === m.alertSeq && e.type === m.alertType,
      )
    ) {
      await chrome.notifications.clear(m.id).catch(() => {});
      delete m.lastAlert;
      delete m.alertSeq;
      delete m.alertType;
    }
    if (prefs) await notify(m, prefs);
  }
}
async function correct(scope, changes = {}) {
  const state = { ...(await storage.get(null)), ...changes };
  const group = Object.entries(state)
    .filter(([k, m]) => k.startsWith("m_") && m.scope === scope)
    .map(([, m]) => m);
  await recheck(group);
  if (group.length)
    await storage.set(Object.fromEntries(group.map((m) => ["m_" + m.id, m])));
}
async function notify(m, prefs) {
  if (prefs.alerts === "off") return;
  const usable = summary(m).all.filter(
    (e) =>
      e.type === "likely" || (prefs.alerts === "all" && e.type === "uncertain"),
  );
  const event = usable
    .filter((e) => e.seq > (m.checked || 0))
    .sort((a, b) => a.seq - b.seq)
    .at(-1);
  if (event && Date.now() - event.stamp < 15000) scheduleAlert();
  if (
    !event ||
    event.seq <= (m.checked || 0) ||
    Date.now() - event.stamp < 15000
  )
    return;
  m.checked = event.seq;
  if (
    !shouldNotify(
      event,
      usable[usable.indexOf(event) - 1],
      m.lastAlert,
      prefs,
    ) ||
    Date.now() - event.stamp > 3600000
  )
    return;
  try {
    await chrome.notifications.create(m.id, {
      type: "basic",
      iconUrl: "icon.png",
      title: "Quietpost",
      message:
        event.type === "likely"
          ? "Likely open · View activity for details"
          : "Uncertain image request · View activity for details",
    });
    m.lastAlert = event.stamp;
    m.alertSeq = event.seq;
    m.alertType = event.type;
  } catch {
    /* Notification permissions are optional at the OS level. */
  }
}
async function sync() {
  const state = await storage.get(null),
    prefs = { ...defaults, ...state.prefs };
  const messages = new Map();
  for (const [key, m] of Object.entries(state)) {
    if (key.startsWith("undo_")) {
      try {
        await api("/messages/" + key.slice(5), "DELETE");
        await storage.remove(key);
      } catch {
        /* retry next poll */
      }
      continue;
    }
    if (!key.startsWith("m_")) continue;
    if (Date.now() - m.sent >= 30 * DAY) {
      await storage.remove(key);
      continue;
    }
    if (m.pending) await activate(m);
    messages.set(m.id, m);
  }
  if (!messages.size) {
    await api("/ready");
    await storage.set({ lastSync: Date.now(), problem: false });
    return { ok: true };
  }
  live();
  let cursor = state.cursor || 0;
  for (let page = 0; page < 4; page++) {
    const { events } = await api("/events?after=" + cursor);
    for (const e of events) {
      const m = messages.get(e.mid);
      if (m && !m.events.some((old) => old.seq === e.seq)) m.events.push(e);
      cursor = e.seq;
    }
    if (events.length < 250) break;
  }
  const groups = new Map();
  for (const m of messages.values()) {
    if (!groups.has(m.scope)) groups.set(m.scope, []);
    groups.get(m.scope).push(m);
  }
  for (const group of groups.values()) await recheck(group, prefs);
  const updates = { cursor, lastSync: Date.now(), problem: false };
  for (const m of messages.values()) {
    updates["m_" + m.id] = m;
  }
  await storage.set(updates);
  return { ok: true };
}
async function poll() {
  try {
    if (!(await connection())) return { ok: false };
    return await sync();
  } catch {
    await storage.set({ problem: true });
    return { ok: false };
  }
}
function openActivity(id) {
  return chrome.tabs.create({
    url: chrome.runtime.getURL("activity.html") + (valid(id) ? "#" + id : ""),
  });
}
function threadRefs(msg) {
  return Array.isArray(msg.threads)
    ? msg.threads
        .filter(
          (id) => typeof id === "string" && /^[a-zA-Z0-9:_-]{8,120}$/.test(id),
        )
        .slice(0, 5)
    : [];
}
const account = (value) =>
  typeof value === "string" &&
  /^[^@\s:]{1,128}@[^@\s:]{1,128}\.[^@\s:]{1,63}$/.test(value);
const messageRef = (value) =>
  typeof value === "string" && /^[a-zA-Z0-9:_-]{8,120}$/.test(value)
    ? value
    : "";
function noteView(m, when, kind) {
  if (m.views.length && when - m.views.at(-1) < 1500) return false;
  m.views.push(when);
  m.views = m.views.slice(-100);
  m.viewKinds = { ...m.viewKinds, [when]: kind };
  for (const time in m.viewKinds)
    if (+time < m.views[0]) delete m.viewKinds[time];
  return true;
}
async function setExclusion(scope, address, blocked) {
  if (!account(scope) || !account(address) || scope === address)
    return { ok: false };
  const key = "excluded_" + scope;
  const list = new Set((await read(key)) || []);
  if (blocked) list.add(address);
  else list.delete(address);
  await storage.set({ [key]: [...list].sort() });
  return { ok: true };
}
async function handle(msg, sender) {
  if (
    sender.url === chrome.runtime.getURL("setup.html") &&
    sender.frameId === 0 &&
    msg.op === "pair"
  )
    return pairWorker(msg.pair);
  const dashboard =
    sender.url?.split("#")[0] === chrome.runtime.getURL("activity.html");
  const gmail = sender.url?.startsWith("https://mail.google.com/");
  if (!dashboard && !gmail) return;
  if (dashboard) {
    if (msg.op === "exclude")
      return setExclusion(msg.scope, msg.address, msg.blocked);
    if (msg.op === "sync") return poll();
    if (msg.op === "assign" && valid(msg.id) && account(msg.scope)) {
      const m = await read("m_" + msg.id);
      if (
        !m ||
        account(m.scope) ||
        !((await read("accounts")) || []).includes(msg.scope)
      )
        return { ok: false };
      m.scope = msg.scope;
      await save(m);
      return { ok: true };
    }
    if (msg.op === "delete" && valid(msg.id)) {
      await api("/messages/" + msg.id, "DELETE");
      const deleted = await read("m_" + msg.id);
      await storage.remove("m_" + msg.id);
      await chrome.notifications.clear(msg.id);
      if (deleted) await correct(deleted.scope);
      return { ok: true };
    }
    return;
  }
  if (!account(msg.scope)) return { ok: false };
  const current = await connection();
  if (!current) return { setup: true };
  const { origin } = current;
  if (msg.op === "preferences")
    return {
      excluded: (await read("excluded_" + msg.scope)) || [],
      footer: !!(await read("footer_" + msg.scope)),
    };
  if (msg.op === "settings") {
    await chrome.tabs.create({
      url:
        chrome.runtime.getURL("activity.html") +
        (msg.page === "gmail" ? "#gmail=" : "#privacy=") +
        encodeURIComponent(msg.scope),
    });
    return { ok: true };
  }
  if (msg.op === "response" || msg.op === "matchResponse") {
    if (
      !account(msg.sender) ||
      !messageRef(msg.thread) ||
      !messageRef(msg.messageId)
    )
      return;
    const records = Object.entries(await storage.get(null))
      .filter(([k]) => k.startsWith("m_"))
      .map(([, m]) => m);
    const m = responseTarget(records, msg);
    if (!m || m.messageId === msg.messageId) return;
    if (msg.op === "matchResponse") return { ok: true };
    const field = msg.bounce ? "bounced" : "replied";
    if (!m[field] || msg.stamp < m[field]) {
      m[field] = msg.stamp;
      await save(m);
    }
    if (!msg.bounce && msg.optOut && !m.optOutIds?.includes(msg.messageId)) {
      await setExclusion(msg.scope, msg.sender, true);
      m.optOutIds = [...(m.optOutIds || []), msg.messageId];
      await save(m);
    }
    return { ok: true };
  }
  if (msg.op === "origin") {
    const skipped = (await read("skipped")) || {};
    for (const [id, when] of Object.entries(skipped))
      if (Date.now() - when > 30 * DAY) delete skipped[id];
    // Carry old opt-outs forward only when both slot and draft ID match.
    // Never expose an earlier slot's message history to a Gmail tab.
    const slot = sender.url.match(/\/u\/(\d+)\//)?.[1];
    if (slot)
      for (const [key, when] of Object.entries(skipped)) {
        if (key.startsWith(slot + ":")) {
          skipped[msg.scope + ":" + key.slice(slot.length + 1)] = when;
          delete skipped[key];
        }
      }
    const accounts = [
      ...new Set([...((await read("accounts")) || []), msg.scope]),
    ];
    await storage.set({ skipped, accounts });
    return {
      origin,
      excluded: (await read("excluded_" + msg.scope)) || [],
      footer: !!(await read("footer_" + msg.scope)),
      skipped: Object.keys(skipped).filter((id) =>
        id.startsWith(msg.scope + ":"),
      ),
    };
  }
  if (
    msg.op === "skipDraft" &&
    msg.draft?.startsWith(msg.scope + ":") &&
    /^[\w.-]{5,180}$/.test(msg.draft.slice(msg.scope.length + 1))
  ) {
    const skipped = (await read("skipped")) || {};
    if (msg.off) skipped[msg.draft] = Date.now();
    else delete skipped[msg.draft];
    await storage.set({ skipped });
    return { ok: true };
  }
  if (msg.op === "refresh") return poll();
  if (msg.op === "foreground") {
    if (Date.now() - ((await read("lastSync")) || 0) < 12000) return;
    return poll();
  }
  if (msg.op === "localView") {
    const ids = threadRefs(msg),
      ref = messageRef(msg.messageId);
    if (!ref && !ids.length) return;
    const changes = {};
    for (const [key, m] of Object.entries(await storage.get(null))) {
      if (!key.startsWith("m_") || m.scope !== msg.scope) continue;
      // Exact message first. A reply may reload several sent copies in one thread.
      if (
        ref
          ? m.messageId !== ref
          : msg.kind !== "reply" || !m.threads?.some((id) => ids.includes(id))
      )
        continue;
      if (noteView(m, Date.now(), msg.kind === "reply" ? "reply" : "expand"))
        changes[key] = m;
    }
    if (Object.keys(changes).length) await correct(msg.scope, changes);
    return { ok: true };
  }
  if (msg.op === "list") {
    const state = await storage.get(null);
    return {
      rows: Object.entries(state)
        .filter(
          ([k, m]) =>
            k.startsWith("m_") &&
            m.scope === msg.scope &&
            Date.now() - m.sent < 30 * DAY,
        )
        .map(([, m]) => withGmail(m))
        .map((m) => ({
          id: m.id,
          subject: m.subject,
          threads: m.threads,
          scope: m.scope,
          to: m.to,
          sent: m.sent,
          ...receipt(m),
        }))
        .sort((a, b) => b.sent - a.sent),
      mailbox:
        state.mailbox?.scope === msg.scope
          ? { error: !!state.mailbox.error, lastSync: state.mailbox.lastSync }
          : null,
      problem: state.problem,
      lastSync: state.lastSync,
    };
  }
  if (!valid(msg.id)) return;
  const stored = await read("m_" + msg.id);
  if (!stored && msg.op === "prepare") {
    await api("/prepare/" + msg.id, "POST");
    return { ok: true };
  }
  if (!stored && msg.op === "cancel") {
    await api("/messages/" + msg.id, "DELETE");
    return { ok: true };
  }
  if (
    msg.op === "send" &&
    !stored &&
    ["sdk", "gmail", "copy"].includes(msg.confirmation)
  ) {
    const m = {
      id: msg.id,
      threads: threadRefs(msg),
      scope: msg.scope,
      subject: String(msg.subject || "").slice(0, 180),
      to: String(msg.to || "").slice(0, 240),
      sent: Date.now(),
      recipients: Array.isArray(msg.recipients)
        ? msg.recipients.filter(account).slice(0, 500)
        : [],
      verifiedThreads: msg.sdkThread ? threadRefs(msg) : [],
      confirmation: msg.confirmation,
      messageId: messageRef(msg.messageId),
      pending: true,
      views: [],
      events: [],
    };
    await save(m);
    await activate(m);
    return { ok: !m.pending };
  }
  if (!stored) return;
  // Legacy records have only a numeric Gmail slot. A sender match plus
  // the original pixel in an unquoted sent copy can establish ownership.
  if (
    !account(stored.scope) &&
    msg.op === "view" &&
    msg.ownCopy &&
    messageRef(msg.messageId)
  ) {
    stored.scope = msg.scope;
    await save(stored);
  }
  if (stored.scope !== msg.scope) return;
  if (
    msg.op === "undo" &&
    stored.confirmation &&
    Date.now() - stored.sent < 120000
  ) {
    await storage.set({ ["undo_" + msg.id]: true });
    await storage.remove("m_" + msg.id);
    await chrome.notifications.clear(msg.id);
    await correct(msg.scope);
    try {
      await api("/messages/" + msg.id, "DELETE");
      await storage.remove("undo_" + msg.id);
    } catch {
      /* retry next poll */
    }
    return { ok: true };
  }
  if (["bindThread", "identify", "view"].includes(msg.op)) {
    const threads = threadRefs(msg),
      ref = messageRef(msg.messageId);
    const exact =
      msg.op === "identify" ||
      (msg.op === "view" &&
        msg.ownCopy &&
        ref &&
        (!stored.messageId || stored.messageId === ref));
    let dirty = false;
    if (
      threads.length &&
      (exact || (!stored.threads?.length && msg.op === "bindThread"))
    ) {
      const next =
        exact && msg.op === "identify"
          ? threads
          : [...new Set([...threads, ...(stored.threads || [])])].slice(0, 5);
      if (JSON.stringify(stored.threads) !== JSON.stringify(next)) {
        stored.threads = next;
        dirty = true;
      }
    }
    if (
      exact &&
      threads.length &&
      JSON.stringify(threads) !== JSON.stringify(stored.verifiedThreads)
    ) {
      stored.verifiedThreads = threads;
      dirty = true;
    }
    if (exact && ref && ref !== stored.messageId) {
      stored.messageId = ref;
      dirty = true;
    }
    if (
      msg.op === "view" &&
      noteView(stored, Date.now(), msg.kind === "expand" ? "expand" : "view")
    )
      dirty = true;
    if (dirty) await correct(msg.scope, { ["m_" + stored.id]: stored });
    if (msg.op !== "view") return { ok: true };
  }
  if (msg.op === "view" || msg.op === "status" || msg.op === "details")
    return receipt(withGmail(stored), msg.op === "details");
}
function receipt(m, details = false) {
  const { status, likely, unsure, all } = summary(m);
  return {
    status,
    replied: m.replied,
    bounced: m.bounced,
    optedOut: !!m.optOutIds?.length,
    count: likely.length,
    uncertain: unsure.length,
    first: likely[0]?.stamp,
    latest: likely.at(-1)?.stamp,
    filtered: all.length - likely.length - unsure.length,
    ...(details
      ? {
          sent: m.sent,
          confirmation: m.confirmation,
          events: all.map(({ type, stamp, why }) => ({ type, stamp, why })),
        }
      : {}),
  };
}
chrome.runtime.onMessage.addListener((msg, sender, respond) => {
  if (msg?.type === "inboxsdk__injectPageWorld") {
    if (
      !sender.url?.startsWith("https://mail.google.com/") ||
      sender.frameId !== 0 ||
      !sender.tab ||
      !sender.documentId
    )
      return;
    chrome.scripting
      .executeScript({
        target: { tabId: sender.tab.id, documentIds: [sender.documentId] },
        world: "MAIN",
        files: ["pageWorld.js"],
      })
      .then(
        () => respond(true),
        () => respond(false),
      );
    return true;
  }
  if (["gmailConnect", "gmailRun", "gmailDisconnect"].includes(msg?.op)) {
    if (
      sender.url?.split("#")[0] !== chrome.runtime.getURL("activity.html") ||
      sender.frameId !== 0 ||
      !account(msg.scope)
    )
      return;
    mailboxAction(msg.op, msg.scope).then(respond, () =>
      respond({ error: "offline" }),
    );
    return true;
  }
  serialize(() => handle(msg, sender)).then(respond, () =>
    respond({ ok: false }),
  );
  return true;
});
chrome.action.onClicked.addListener(async (tab) => {
  if (!(await connection())) return chrome.runtime.openOptionsPage();
  if (tab.url?.startsWith("https://mail.google.com/")) {
    try {
      if (await chrome.tabs.sendMessage(tab.id, { op: "toggleActivity" }))
        return;
    } catch {}
  }
  return openActivity();
});
chrome.storage.onChanged.addListener(async (changes, area) => {
  if (
    area === "local" &&
    Object.keys(changes).some(
      (k) => k.startsWith("excluded_") || k.startsWith("footer_"),
    )
  ) {
    for (const tab of await chrome.tabs.query({
      url: "https://mail.google.com/*",
    }))
      chrome.tabs
        .sendMessage(tab.id, { op: "preferencesChanged" })
        .catch(() => {});
  }
  if (
    area !== "local" ||
    !Object.keys(changes).some(
      (k) =>
        k.startsWith("m_") ||
        k === "lastSync" ||
        k === "mailbox" ||
        k === "problem",
    )
  )
    return;
  for (const tab of await chrome.tabs.query({
    url: "https://mail.google.com/*",
  }))
    chrome.tabs.sendMessage(tab.id, { op: "activityChanged" }).catch(() => {});
});
chrome.notifications.onClicked.addListener((id) => openActivity(id));
chrome.alarms.onAlarm.addListener((a) => {
  if (a.name === "poll") serialize(poll);
});
async function schedule() {
  if ((await chrome.alarms.get("poll"))?.periodInMinutes !== 0.5)
    await chrome.alarms.create("poll", { periodInMinutes: 0.5 });
}
chrome.runtime.onInstalled.addListener(async ({ reason }) => {
  await schedule();
  if (
    reason === "install" &&
    chrome.runtime.getManifest().options_ui &&
    !(await connection())
  )
    await chrome.runtime.openOptionsPage();
});
chrome.permissions.onRemoved.addListener(async ({ origins }) => {
  const { connection: pair } = await storage.get("connection");
  if (!pair || !origins?.length || (await connection())) return;
  for (const tab of await chrome.tabs.query({
    url: "https://mail.google.com/*",
  }))
    chrome.tabs.sendMessage(tab.id, { op: "pairingLost" }).catch(() => {});
});
chrome.runtime.onStartup.addListener(schedule);
schedule();
