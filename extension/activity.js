import { oauthState } from "./oauth.js";
import { summary, defaults, names, withGmail } from "./filter.js";
const $ = (id) => document.getElementById(id);
const el = (tag, text, cls) => {
  const elem = document.createElement(tag);
  if (text != null) elem.textContent = text;
  if (cls) elem.className = cls;
  return elem;
};
const date = (ms) =>
  ms
    ? new Date(ms).toLocaleString(undefined, {
        month: "short",
        day: "numeric",
        hour: "numeric",
        minute: "2-digit",
      })
    : "—";
const remote = (msg) => chrome.runtime.sendMessage(msg);
let state = {},
  selected = location.hash.slice(1),
  deleting,
  account,
  privacyAccount;
function empty(title, text, image = false) {
  const box = el("div", null, "empty");
  if (image) {
    const img = el("img");
    img.src = "icon.png";
    img.alt = "";
    box.append(img);
  }
  box.append(el("h2", title), el("p", text));
  return box;
}
function pill(text) {
  return el(
    "span",
    text,
    "pill " +
      (text === "Likely open"
        ? "likely"
        : text === "Uncertain"
          ? "uncertain"
          : ""),
  );
}
function withCount(element, message) {
  if (!message.pending || message.likely.length)
    element.dataset.qpCount = message.likely.length;
  return element;
}
function draw() {
  const group = (m) => (m?.scope?.includes?.("@") ? m.scope : "legacy");
  const records = Object.values(state).filter((m) => m?.id && m.events);
  const accounts = [
    ...new Set([...(state.accounts || []), ...records.map(group)]),
  ];
  if (!account && /^#(privacy|gmail)=/.test(location.hash))
    account = decodeURIComponent(
      location.hash.slice(location.hash.indexOf("=") + 1),
    );
  if (!accounts.includes(account))
    account =
      selected && state["m_" + selected]
        ? group(state["m_" + selected])
        : accounts[0];
  $("account").replaceChildren(
    ...accounts.map(
      (key) => new Option(key === "legacy" ? "Earlier messages" : key, key),
    ),
  );
  $("account").hidden = !accounts.length;
  if (account) $("account").value = account;
  $("privacy").disabled = !account || account === "legacy";
  $("gmail").disabled = $("privacy").disabled;
  if ($("mailSettings").open) drawMail();
  if ($("controls").open) drawControls();
  const data = Object.entries(state)
    .filter(([k, m]) => k.startsWith("m_") && group(m) === account)
    .map(([, m]) => ({ ...withGmail(m), ...summary(m) }))
    .sort((a, b) => b.sent - a.sent);
  const stats = [
    [data.length, "Tracked messages"],
    [data.filter((m) => m.likely.length).length, "With likely opens"],
    [data.filter((m) => m.status === "Uncertain").length, "Uncertain only"],
    [
      data.reduce(
        (n, m) => n + m.all.length - m.likely.length - m.unsure.length,
        0,
      ),
      "Filtered requests",
    ],
  ];
  $("stats").replaceChildren(
    ...stats.map(([v, t]) => {
      const d = el("div");
      d.append(el("b", v), t);
      return d;
    }),
  );
  const q = $("search").value.toLowerCase(),
    f = $("filter").value;
  const list = data.filter(
    (m) =>
      (m.subject + " " + m.to).toLowerCase().includes(q) &&
      (!f || m.status === f),
  );
  const m = list.find((d) => d.id === selected) || list[0];
  selected = m?.id;
  const detail = $("detail"),
    messages = $("messages");
  $("syncState").textContent = state.problem
    ? "Offline · Showing saved activity"
    : state.lastSync
      ? "Updated " + date(state.lastSync)
      : "Connecting…";
  if (!m) {
    messages.replaceChildren(
      empty(
        data.length ? "No matches" : "No tracked mail yet",
        data.length
          ? "Try a different search or filter."
          : "Your tracked Gmail messages appear here after you press Send.",
      ),
    );
    detail.replaceChildren(
      empty(
        "Track a message",
        "Tracking starts on in Gmail. Click ✓ Tracking beside Send to turn it off for one message. Open Quietpost in Gmail to see results there.",
        true,
      ),
    );
    return;
  }
  messages.replaceChildren(
    ...list.map((item) => {
      const btn = el("button", null, "item"),
        row = el("div", null, "row");
      btn.setAttribute("aria-current", item.id === m.id);
      row.append(
        withCount(pill(item.status), item),
        el("small", date(item.sent)),
      );
      btn.append(
        el("strong", item.subject || "(No subject)"),
        el("div", item.to || "Recipient unavailable", "to"),
        row,
      );
      if (item.bounced || item.replied)
        btn.append(
          el(
            "small",
            item.bounced ? "Possible delivery failure" : "Reply observed",
          ),
        );
      btn.onclick = () => {
        selected = item.id;
        history.replaceState(null, "", "#" + selected);
        draw();
        detail.scrollTop = 0;
      };
      return btn;
    }),
  );
  const facts = el("div", null, "summary");
  const first = m.likely[0],
    last = m.likely.at(-1);
  for (const [label, value] of [
    ["First likely open", date(first?.stamp)],
    ["Last likely open", date(last?.stamp)],
    ["Likely opens", m.likely.length],
    [
      "Time to first likely open",
      first ? duration(first.stamp - first.sent) : "—",
    ],
  ]) {
    const block = el("div");
    const metric = el("b", value);
    if (label === "Likely opens") withCount(metric, m);
    block.append(el("small", label), metric);
    facts.append(block);
  }
  detail.replaceChildren(
    withCount(pill(m.status), m),
    el("h2", m.subject || "(No subject)"),
    el("p", m.to || "Recipient unavailable"),
    facts,
  );
  if (m.replied) detail.append(el("p", "Reply observed · " + date(m.replied)));
  if (m.bounced)
    detail.append(el("p", "Possible delivery failure · " + date(m.bounced)));
  if (m.optOutIds?.length) detail.append(el("p", "Tracking opt-out received"));
  if (account === "legacy" && state.accounts?.length) {
    const picker = el("select"),
      assign = el("button", "Assign message");
    picker.setAttribute("aria-label", "Original Gmail account");
    picker.append(
      new Option("Choose original account", ""),
      ...state.accounts.map((a) => new Option(a, a)),
    );
    assign.disabled = true;
    picker.onchange = () => (assign.disabled = !picker.value);
    assign.onclick = async () => {
      const scope = picker.value;
      if (!scope) return;
      if ((await remote({ op: "assign", scope, id: m.id }))?.ok) {
        selected = m.id;
        account = scope;
        await load();
      }
    };
    detail.append(
      el(
        "p",
        "Earlier versions did not record the sending account. Assign this message to restore its badge in Gmail.",
      ),
      picker,
      assign,
    );
  }
  if (m.pending)
    detail.append(
      el(
        "p",
        "Waiting for the server. Image requests before activation cannot be recovered.",
      ),
    );
  detail.append(el("h3", "Activity · " + m.all.length + " requests"));
  for (const e of [...m.all].reverse()) {
    const line = el("div", null, "line"),
      info = el("div");
    info.append(pill(names[e.type]), el("p", e.why));
    const time = el("time", date(e.stamp));
    time.title = new Date(e.stamp).toLocaleString();
    line.append(info, time);
    detail.append(line);
  }
  const start = el("div", null, "line");
  start.append(
    el(
      "span",
      m.confirmation ? "Gmail confirmed send" : "Send pressed in Gmail",
    ),
    el("time", date(m.sent)),
  );
  detail.append(start);
  const footer = el("div", null, "foot"),
    button = el("button", "Stop and delete", "danger");
  button.onclick = () => {
    deleting = m.id;
    $("remove").showModal();
  };
  footer.append(
    el("small", "Shared or forwarded copies use the same pixel."),
    button,
  );
  detail.append(footer);
}
function duration(ms) {
  const secs = Math.floor(ms / 1000);
  if (secs < 60) return secs + " sec";
  if (secs < 3600) return Math.floor(secs / 60) + " min";
  return (
    Math.floor(secs / 3600) + " hr " + (Math.floor(secs / 60) % 60) + " min"
  );
}
async function load() {
  state = await chrome.storage.local.get(null);
  draw();
}
async function sync() {
  $("sync").disabled = true;
  try {
    await remote({ op: "sync" });
    await load();
  } finally {
    $("sync").disabled = false;
  }
}
$("sync").onclick = sync;
$("settings").onclick = () => {
  const prefs = { ...defaults, ...state.prefs };
  for (const k of Object.keys(defaults)) $(k).value = prefs[k];
  $("options").returnValue = "";
  $("options").showModal();
};
$("options").onclose = () => {
  if ($("options").returnValue === "save")
    chrome.storage.local.set({
      prefs: {
        alerts: $("alerts").value,
        cooldown: Number($("cooldown").value),
        quietDays: Number($("quietDays").value),
      },
    });
};
$("remove").onclose = async () => {
  const action = $("remove").returnValue;
  $("remove").returnValue = "";
  if (
    action === "delete" &&
    !(await remote({ op: "delete", id: deleting }))?.ok
  )
    alert("Deletion failed. Check your connection and retry.");
};
$("account").onchange = () => {
  account = $("account").value;
  selected = "";
  $("filter").value = "";
  $("search").value = "";
  history.replaceState(null, "", location.pathname);
  draw();
};
$("search").oninput = draw;
$("filter").onchange = draw;
chrome.storage.onChanged.addListener(load);
function drawControls() {
  $("owner").textContent = privacyAccount;
  $("footer").checked = !!state["footer_" + privacyAccount];
  $("excluded").replaceChildren(
    ...(state["excluded_" + privacyAccount] || []).map((address) => {
      const line = el("div", null, "row"),
        remove = el("button", "Remove");
      remove.onclick = () => exclude(address, false);
      line.append(el("span", address), remove);
      return line;
    }),
  );
}
async function exclude(address, blocked) {
  if (
    (await remote({ op: "exclude", scope: privacyAccount, address, blocked }))
      ?.ok
  ) {
    $("address").value = "";
    await load();
  } else alert("Enter a recipient email address.");
}
$("privacy").onclick = () => {
  privacyAccount = account;
  $("address").value = "";
  drawControls();
  $("controls").showModal();
};
$("add").onsubmit = (e) => {
  e.preventDefault();
  exclude($("address").value.trim().toLowerCase(), true);
};
$("done").onclick = () => $("controls").close();
$("footer").onchange = () =>
  chrome.storage.local.set({
    ["footer_" + privacyAccount]: $("footer").checked,
  });
let mailAccount,
  busy = false,
  issue = "";
const oauth = oauthState(chrome.runtime);
const failures = {
  cancelled: "Google sign-in was canceled. Choose Connect Gmail to try again.",
  signin: "Sign in to Chrome with this Gmail account, then try again.",
  scope: "Choose the read-only Gmail metadata permission to enable sync.",
  mismatch:
    "The signed-in Chrome account differs from this Gmail account. Use the matching Chrome profile.",
  auth: oauth.shared
    ? "Google access was unavailable. Use the matching Chrome profile. During testing, only accounts on the tester list can connect."
    : "Google access is unavailable. Check this Chrome profile’s sign-in, your Google project’s audience and test users, and that its client matches this extension ID. Then reconnect.",
  expired: "Google access expired. Reconnect Gmail.",
  denied:
    "Google declined the request. Check the Gmail API, test users and Workspace policy.",
  quota: "Google’s request limit was reached. Try again later.",
  offline: "Couldn’t reach Gmail. Try again later.",
  account: "Disconnect the other Gmail account in this profile first.",
  permission: "Allow access to the Gmail API host to connect.",
  busy: "Another sync is running. Try again shortly.",
  off: "Sync is off.",
};
function drawMail() {
  const { configured, shared, wrongId } = oauth;
  const active = state.mailbox,
    other = active && active.scope !== mailAccount;
  const current = other ? null : active,
    problem = issue || current?.error;
  const reconnect = problem && !["offline", "quota", "busy"].includes(problem);
  $("mailAccount").textContent = mailAccount;
  $("mailSetup").hidden = configured || shared;
  $("mailShared").hidden = !shared;
  $("mailShared").textContent = wrongId
    ? "This copy’s extension ID does not match the registered app. Install the official build to connect Gmail."
    : "Quietpost uses Vibeformance’s Google app. Sign in with the account shown above. No Google Cloud setup is needed. During testing, access is limited to invited accounts.";
  $("extensionId").textContent = chrome.runtime.id;
  $("mailBadge").textContent = !configured
    ? "Setup needed"
    : current
      ? problem
        ? "Check access"
        : "On"
      : "Off";
  $("mailBadge").dataset.enabled = String(!!current && !problem && configured);
  $("mailInfo").textContent = busy
    ? "Checking Gmail…"
    : other
      ? failures.account
      : problem
        ? failures[problem] || failures.offline
        : current && configured
          ? "Last check · " +
            date(current.lastSync) +
            " · " +
            current.checked +
            " of " +
            current.total +
            " eligible thread checks completed." +
            (current.missing
              ? " Missing sent copies · " + current.missing
              : "") +
            (current.total > current.checked
              ? " Remaining conversations rotate into later checks."
              : "")
          : "Optional. Your existing tracking works with sync off.";
  $("mailConnect").hidden = !configured || !!other || !!(current && !reconnect);
  $("mailConnect").textContent = current ? "Reconnect" : "Connect Gmail";
  $("mailRun").hidden = !configured || !current || !!reconnect;
  $("mailDisconnect").hidden = !current;
  for (const id of ["mailConnect", "mailRun", "mailDisconnect", "mailDone"])
    $(id).disabled = busy;
}
$("gmail").onclick = () => {
  mailAccount = account;
  issue = "";
  drawMail();
  $("mailSettings").showModal();
};
$("mailDone").onclick = () => $("mailSettings").close();
$("mailSettings").oncancel = (e) => {
  if (busy) e.preventDefault();
};
async function mailAction(op) {
  if (busy) return;
  busy = true;
  issue = "";
  drawMail();
  try {
    if (
      op === "gmailConnect" &&
      !(await chrome.permissions.request({
        origins: ["https://gmail.googleapis.com/*"],
      }))
    ) {
      issue = "permission";
      return;
    }
    const result = await remote({ op, scope: mailAccount });
    issue = result?.ok ? "" : result?.error || "offline";
  } catch {
    issue = "offline";
  } finally {
    busy = false;
    await load();
  }
}
$("mailConnect").onclick = () => mailAction("gmailConnect");
$("mailRun").onclick = () => mailAction("gmailRun");
$("mailDisconnect").onclick = () => mailAction("gmailDisconnect");
await load();
if (location.hash.startsWith("#gmail=") && !$("gmail").disabled)
  $("gmail").click();
if (location.hash.startsWith("#privacy=") && !$("privacy").disabled)
  $("privacy").click();
await sync();
