// This module is used only by the extension service worker. It has no access
// to the tracking service configuration or its request helper.
import { DAY } from "./filter.js";
export const GMAIL_SCOPE = "https://www.googleapis.com/auth/gmail.metadata";
export const GMAIL_HOST = "https://gmail.googleapis.com/*";
const base = "https://gmail.googleapis.com/gmail/v1/users/me/";
const valid = (id) => typeof id === "string" && /^[a-f0-9]{8,32}$/i.test(id);
const fields = "id,threadId,internalDate,labelIds,payload(headers(name,value))";
const headers = [
  "From",
  "Message-ID",
  "In-Reply-To",
  "Auto-Submitted",
  "Content-Type",
  "Subject",
];
const header = (m, key) =>
  m.payload?.headers
    ?.find((h) => h.name?.toLowerCase() === key.toLowerCase())
    ?.value?.trim() || "";
const system = /^(mailer-daemon|postmaster)@/i;
const sent = (m) => m.labelIds?.includes("SENT");
function sender(m) {
  const value = header(m, "From").toLowerCase();
  const address = value.match(/<([^<>\s]+@[^<>\s]+)>\s*$/)?.[1] || value;
  return /^[^\s<>,@]+@[^\s<>,@]+$/.test(address) ? address : "";
}
export function plan(records, scope, now, limit = 16) {
  const groups = new Map();
  for (const m of records) {
    if (m.scope !== scope || now - m.sent >= 30 * DAY || !valid(m.messageId))
      continue;
    const thread =
      m.verifiedThreads?.find(valid) ||
      (m.gmail?.source === m.messageId && valid(m.gmail.thread)
        ? m.gmail.thread
        : null);
    const key = thread ? "t" + thread : "m" + m.messageId;
    if (!groups.has(key))
      groups.set(key, {
        thread,
        message: m.messageId,
        records: [],
        checked: Infinity,
      });
    const group = groups.get(key);
    group.records.push(m);
    group.checked = Math.min(
      group.checked,
      m.gmail?.source === m.messageId ? m.gmail.checked || 0 : 0,
    );
  }
  const jobs = [...groups.values()].sort((a, b) => a.checked - b.checked);
  return { total: jobs.length, jobs: jobs.slice(0, limit) };
}

// Require the actual sent copy, never a guessed subject or conversation row.
// A reference to another message must not be attributed to our tracked send.
export function matchThread(thread, records, scope, now) {
  if (!valid(thread.id) || !Array.isArray(thread.messages)) return [];
  const items = thread.messages.filter(
    (m) =>
      m.threadId === thread.id &&
      valid(m.id) &&
      Number(m.internalDate) > 0 &&
      Number(m.internalDate) <= now + 60000 &&
      !m.labelIds?.some((l) => ["DRAFT", "TRASH", "SPAM"].includes(l)),
  );
  const outgoing = items.filter(sent);
  const pairs = records
    .filter((r) => r.scope === scope)
    .map((record) => ({
      record,
      copy: outgoing.find((m) => m.id === record.messageId),
    }))
    .filter((x) => x.copy);
  for (const m of items) {
    if (sent(m)) continue;
    const from = sender(m),
      stamp = Number(m.internalDate);
    if (!from || from === scope) continue;
    const bounce = system.test(from);
    if (bounce) {
      if (
        !/delivery (?:status notification\s*\(failure\)|failed|failure)|undeliverable|returned mail|mail delivery failed|failure notice|permanent failure/i.test(
          header(m, "Subject"),
        )
      )
        continue;
    } else if (
      !/^(?:no(?:;.*)?)?$/i.test(header(m, "Auto-Submitted")) ||
      /report-type\s*=\s*"?delivery-status/i.test(header(m, "Content-Type"))
    )
      continue;
    const target = header(m, "In-Reply-To");
    const possible = outgoing.filter(
      (o) =>
        Number(o.internalDate) < stamp &&
        (!target || header(o, "Message-ID") === target),
    );
    // Without an explicit reference, even an untracked intervening send
    // makes attribution ambiguous.
    if (possible.length !== 1) continue;
    const eligible = pairs.filter(
      (p) =>
        p.copy === possible[0] &&
        (bounce || p.record.recipients?.includes(from)),
    );
    if (eligible.length !== 1) continue;
    const entry = eligible[0],
      key = bounce ? "bounced" : "replied";
    entry[key] = Math.min(entry[key] || Infinity, stamp);
  }
  return pairs.map(({ record, replied, bounced }) => ({
    id: record.id,
    source: record.messageId,
    thread: thread.id,
    checked: now,
    ...(replied ? { replied } : {}),
    ...(bounced ? { bounced } : {}),
  }));
}

export class GmailError extends Error {}
const fail = (code) => {
  throw new GmailError(code);
};
export async function readGmail({
  identity,
  request = fetch,
  scope,
  records,
  interactive = false,
  signal,
  now = Date.now(),
}) {
  const { jobs, total } = plan(records, scope, now);
  let token;
  async function get(path, params, allowMissing = false) {
    signal.throwIfAborted();
    const url = new URL(base + path);
    for (const [name, value] of params) url.searchParams.append(name, value);
    const res = await request(url.href, {
      method: "GET",
      headers: { Authorization: "Bearer " + token },
      credentials: "omit",
      referrerPolicy: "no-referrer",
      cache: "no-store",
      redirect: "error",
      signal,
    });
    if (res.status === 401) fail("expired");
    if (res.status === 403) fail("denied");
    if (res.status === 429) fail("quota");
    if (res.status === 404 && allowMissing) return null;
    if (!res.ok) fail("offline");
    return res.json();
  }
  async function run(prompt) {
    signal.throwIfAborted();
    let result;
    try {
      result = await identity.getAuthToken({
        interactive: prompt,
        scopes: [GMAIL_SCOPE],
      });
    } catch (error) {
      // Map only familiar cases. Never persist or relay raw identity errors.
      if (/not signed in|sign in to chrome/i.test(error?.message))
        fail("signin");
      if (
        /user (?:did not approve|cancelled|canceled|denied)/i.test(
          error?.message,
        )
      )
        fail("cancelled");
      fail("auth");
    }
    token = result?.token;
    if (!token) fail("auth");
    if (result.grantedScopes && !result.grantedScopes.includes(GMAIL_SCOPE))
      fail("scope");
    const profile = await get("profile", [["fields", "emailAddress"]]);
    if (profile.emailAddress?.toLowerCase() !== scope) fail("mismatch");
    const updates = [];
    let missing = 0;
    for (const job of jobs) {
      let id = job.thread;
      if (!id) {
        const msg = await get(
          "messages/" + job.message,
          [
            ["format", "minimal"],
            ["fields", "id,threadId,labelIds"],
          ],
          true,
        );
        if (msg?.id === job.message && sent(msg) && valid(msg.threadId))
          id = msg.threadId;
      }
      const thread = id
        ? await get(
            "threads/" + id,
            [
              ["format", "metadata"],
              ["fields", "id,messages(" + fields + ")"],
              ...headers.map((name) => ["metadataHeaders", name]),
            ],
            true,
          )
        : null;
      const found =
        thread?.id === id && thread
          ? matchThread(thread, job.records, scope, now)
          : [];
      for (const m of job.records) {
        const update = found.find((x) => x.id === m.id);
        if (!update) missing++;
        updates.push(update || { id: m.id, source: m.messageId, checked: now });
      }
    }
    return { updates, total, checked: jobs.length, missing };
  }
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      return await run(interactive && attempt === 0);
    } catch (e) {
      if (
        e instanceof GmailError &&
        ["expired", "mismatch"].includes(e.message) &&
        token
      )
        await identity.removeCachedAuthToken({ token }).catch(() => {});
      if (!(e instanceof GmailError) || e.message !== "expired" || attempt)
        throw e;
    }
  }
}
