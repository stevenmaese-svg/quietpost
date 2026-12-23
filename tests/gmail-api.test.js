import test from "node:test";
import assert from "node:assert/strict";
import {
  readGmail,
  plan,
  matchThread,
  GMAIL_SCOPE,
  GMAIL_HOST,
} from "../extension/gmail-api.js";
import { gmailSync } from "../extension/gmail-sync.js";
import { manifestFor } from "../scripts/gmail-client.js";
import { withGmail, summary, DAY } from "../extension/filter.js";
const scope = "owner@example.test",
  other = "work@example.test",
  recipient = "reader@example.test",
  now = Date.now(),
  threadId = "19100000000abcde",
  mid = "19100000000abcdf";
const client = "123456789012-localtestonly123.apps.googleusercontent.com";
const record = {
  id: "1".repeat(32),
  scope,
  sent: now - 10000,
  verifiedThreads: [threadId],
  messageId: mid,
  recipients: [recipient],
  events: [],
};
const message = (id, from, date, extra = {}, labelIds = []) => ({
  id,
  threadId,
  internalDate: String(date),
  labelIds,
  payload: {
    headers: Object.entries({ From: from, ...extra }).map(([name, value]) => ({
      name,
      value,
    })),
  },
});
const outgoing = message(
  mid,
  scope,
  now - 11000,
  { "Message-ID": "<sent@example.test>" },
  ["SENT"],
);
const incoming = message(
  "19100000000ab123",
  "A Reader <reader@example.test>",
  now - 100,
  { "In-Reply-To": "<sent@example.test>" },
);
const bounce = message(
  "19100000000ab124",
  "mailer-daemon@example.test",
  now - 500,
  { Subject: "Delivery Status Notification (Failure)" },
);
const thread = { id: threadId, messages: [outgoing, incoming, bounce] };
const fixture = (changes = {}) => ({
  scope,
  records: [record],
  signal: new AbortController().signal,
  identity: {
    getAuthToken: async () => ({
      token: "local-token",
      grantedScopes: [GMAIL_SCOPE],
    }),
    removeCachedAuthToken: async () => {},
  },
  ...changes,
});
test("A fresh build requests no identity or Google host access until configured", () => {
  const plain = manifestFor(null);
  assert.equal(plain.oauth2, undefined);
  assert.equal(plain.permissions.includes("identity"), false);
  const api = manifestFor(client);
  assert.deepEqual(api.host_permissions, plain.host_permissions);
  assert.deepEqual(api.optional_host_permissions, [
    "https://*.workers.dev/*",
    GMAIL_HOST,
  ]);
  assert.deepEqual(api.oauth2.scopes, [GMAIL_SCOPE]);
  assert.throws(() => manifestFor("not-a-client"));
});
test("Only verified tracked records with message IDs in the selected account qualify. Rotate batches", () => {
  const rows = Array.from({ length: 18 }, (_, i) => ({
    ...record,
    verifiedThreads: [(1000000000 + i).toString(16)],
    gmail: { source: mid, checked: now - i },
  }));
  const { jobs, total } = plan(
    [
      ...rows,
      { ...record, scope: other },
      { ...record, sent: now - 30 * DAY },
      { ...record, messageId: "../invalid" },
    ],
    scope,
    now,
  );
  assert.equal(total, 18);
  assert.equal(jobs.length, 16);
  assert.equal(jobs[0].thread, rows[17].verifiedThreads[0]);
  assert.equal(
    plan([{ ...record, threads: [threadId], verifiedThreads: [] }], scope, now)
      .jobs[0].thread,
    null,
  );
});
test("Reply and possible failure stay separate from opens and observed activity", () => {
  const [facts] = matchThread(thread, [record], scope, now);
  const m = withGmail({ ...record, gmail: facts });
  assert.equal(m.replied, now - 100);
  assert.equal(m.bounced, now - 500);
  assert.equal(summary(m).likely.length, 0);
  assert.equal(withGmail({ ...m, replied: now - 350 }).replied, now - 350);
  assert.equal(
    withGmail({ ...record, messageId: "other", gmail: facts }).replied,
    undefined,
  );
  assert.doesNotMatch(
    JSON.stringify(facts),
    /@|Subject|From|reader|sent@example/,
  );
});
test("Reject unrelated, ambiguous, stale, draft, self, auto and mismatched activity", () => {
  for (const extra of [
    { ...incoming, internalDate: String(now - 20000) },
    { ...incoming, threadId: "deadbeef" },
    ...["TRASH", "SPAM", "SENT", "DRAFT"].map((label) => ({
      ...incoming,
      labelIds: [label],
    })),
    ...[scope, other, "postmaster@example.test"].map((from) =>
      message("abcdef12", from, now),
    ),
    message("abcdef12", recipient, now, { "Auto-Submitted": "auto-replied" }),
    message("abcdef12", recipient, now, { "In-Reply-To": "<someone-else>" }),
    message("abcdef12", "postmaster@example.test", now, {
      Subject: "Delivery Status Notification (Delay)",
    }),
  ]) {
    const [result] = matchThread(
      { id: threadId, messages: [outgoing, extra] },
      [record],
      scope,
      now,
    );
    assert.ok(!result.replied && !result.bounced);
  }
  const multi = {
    id: threadId,
    messages: [
      outgoing,
      { ...outgoing, id: "ab123456", payload: { headers: [] } },
      message("aaaabbbb", recipient, now),
    ],
  };
  assert.equal(matchThread(multi, [record], scope, now)[0].replied, undefined);
  assert.equal(
    matchThread(
      { ...multi, messages: [...multi.messages, incoming] },
      [record],
      scope,
      now,
    )[0].replied,
    now - 100,
  );
  assert.deepEqual(matchThread(thread, [record], other, now), []);
  assert.deepEqual(
    matchThread({ id: threadId, messages: [incoming] }, [record], scope, now),
    [],
  );
});
test("Only Google receives the token. Requests are read-only, targeted and field limited", async () => {
  const calls = [];
  const result = await readGmail(
    fixture({
      records: [{ ...record, verifiedThreads: [] }],
      request: async (url, o) => {
        const u = new URL(url);
        calls.push(u.pathname);
        assert.equal(u.origin, "https://gmail.googleapis.com");
        assert.equal(o.method, "GET");
        assert.equal(o.credentials, "omit");
        assert.equal(o.redirect, "error");
        assert.equal(o.referrerPolicy, "no-referrer");
        assert.equal(o.body, undefined);
        assert.equal(o.headers.Authorization, "Bearer local-token");
        assert.doesNotMatch(
          url,
          /owner|example|local-token|snippet|raw|body|subject=/i,
        );
        if (u.pathname.endsWith("profile"))
          return Response.json({ emailAddress: scope });
        if (u.pathname.includes("/messages/")) return Response.json(outgoing);
        assert.equal(u.searchParams.get("format"), "metadata");
        assert.ok(
          u.searchParams.getAll("metadataHeaders").includes("In-Reply-To"),
        );
        return Response.json(thread);
      },
    }),
  );
  assert.deepEqual(
    calls.map((p) => p.split("/me/")[1]),
    ["profile", "messages/" + mid, "threads/" + threadId],
  );
  assert.equal(result.updates[0].replied, now - 100);
});
test("Account mismatch stops before a single message request and clears the mismatched token", async () => {
  let count = 0,
    removed = 0;
  const args = fixture({
    request: async () => {
      count++;
      return Response.json({ emailAddress: other });
    },
  });
  args.identity.removeCachedAuthToken = async () => removed++;
  await assert.rejects(readGmail(args), /mismatch/);
  assert.equal(count, 1);
  assert.equal(removed, 1);
});
test("401 refreshes once silently and checks the profile again. Quota and revoked permission are distinct", async () => {
  const attempts = [],
    urls = [];
  const args = fixture({
    interactive: true,
    request: async (url) => {
      urls.push(new URL(url).pathname.split("/me/")[1]);
      if (url.endsWith("profile?fields=emailAddress"))
        return Response.json({ emailAddress: scope });
      return attempts.length === 1
        ? new Response(null, { status: 401 })
        : Response.json(thread);
    },
  });
  args.identity.getAuthToken = async (opts) => {
    attempts.push(opts.interactive);
    return { token: "ok" };
  };
  await readGmail(args);
  assert.deepEqual(attempts, [true, false]);
  assert.deepEqual(urls, [
    "profile",
    "threads/" + threadId,
    "profile",
    "threads/" + threadId,
  ]);
  for (const [code, error] of [
    [403, /denied/],
    [429, /quota/],
    [503, /offline/],
  ]) {
    await assert.rejects(
      readGmail(
        fixture({ request: async () => new Response(null, { status: code }) }),
      ),
      error,
    );
  }
});
test("Off by default, one account only, disconnect during sync cannot restore data or resurrect deleted messages", async (t) => {
  const k = "m_" + record.id,
    state = { accounts: [scope, other], [k]: structuredClone(record) },
    alarms = new Map();
  const event = { addListener() {} };
  const chrome = {
    runtime: {
      getManifest: () => manifestFor(client),
      onStartup: event,
      onInstalled: event,
    },
    permissions: { contains: async () => true, remove: async () => true },
    storage: {
      local: {
        get: async () => structuredClone(state),
        set: async (data) => Object.assign(state, data),
        remove: async (key) => delete state[key],
      },
    },
    identity: {
      ...fixture().identity,
      clearAllCachedAuthTokens: async () => {},
    },
    alarms: {
      onAlarm: event,
      clear: async (k) => alarms.delete(k),
      get: async (k) => alarms.get(k),
      create: async (k, v) => alarms.set(k, v),
    },
  };
  const action = gmailSync(chrome, (fn) => fn());
  const calls = t.mock.method(globalThis, "fetch", async (url) =>
    Response.json(url.includes("/profile?") ? { emailAddress: scope } : thread),
  );
  assert.deepEqual(await action("gmailRun", scope), { error: "off" });
  assert.equal(calls.mock.callCount(), 0);
  assert.ok((await action("gmailConnect", scope)).ok);
  assert.equal(alarms.size, 1);
  assert.equal(state[k].gmail.replied, now - 100);
  assert.doesNotMatch(JSON.stringify(state), /local-token|Delivery Status/);
  assert.equal((await action("gmailRun", other)).error, "account");
  let resume, announce;
  const entered = new Promise((resolve) => (announce = resolve));
  calls.mock.mockImplementation(async () => {
    announce();
    return new Promise(
      (resolve) =>
        (resume = () => resolve(Response.json({ emailAddress: scope }))),
    );
  });
  const pending = action("gmailRun", scope);
  await entered;
  await action("gmailDisconnect", scope);
  resume();
  await pending;
  assert.equal(alarms.size, 0);
  assert.equal(state.mailbox, undefined);
  assert.equal(state[k].gmail, undefined);
  calls.mock.mockImplementation(async (url) => {
    if (url.includes("/threads/")) delete state[k];
    return Response.json(
      url.includes("/profile?") ? { emailAddress: scope } : thread,
    );
  });
  await action("gmailConnect", scope);
  assert.equal(state[k], undefined);
});
