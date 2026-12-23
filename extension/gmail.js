(() => {
  const integration = globalThis.QuietpostGmail;
  let account = "",
    stopped = false;
  const rpc = async (msg, retry = true) => {
    const scope = account;
    if (!scope || stopped || (msg.scope && msg.scope !== scope)) return null;
    try {
      if (!chrome.runtime?.id) {
        shutdown();
        return null;
      }
      const result = await chrome.runtime.sendMessage({ ...msg, scope });
      return account === scope && !stopped ? result : null;
    } catch (err) {
      if (!chrome.runtime?.id || /context invalidated/i.test(err?.message))
        shutdown();
      // Retry only reads and idempotent operations. A transient worker restart
      // must not retarget an old action to a newly selected account.
      else if (
        retry &&
        [
          "list",
          "status",
          "details",
          "send",
          "identify",
          "bindThread",
          "undo",
          "skipDraft",
        ].includes(msg.op)
      ) {
        await new Promise((resolve) => setTimeout(resolve, 350));
        if (account === scope && !stopped) return rpc({ ...msg, scope }, false);
      }
      return null;
    }
  };
  const el = (tag, cls, text) => {
    const e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text != null) e.textContent = text;
    if (tag === "button") e.type = "button";
    return e;
  };
  const editors =
    '[contenteditable="true"][role="textbox"],[contenteditable="true"].Am';
  const buttons =
    '[role="button"].aoO,[role="button"][data-tooltip^="Send ("],[role="button"][aria-label^="Send ("]';
  const states = new Map(),
    receipts = new Map(),
    choices = new WeakMap(),
    skipped = new Set();
  let rowTracker;
  const rowTools = globalThis.QuietpostRows;
  let origin,
    queued = false;
  function boxFor(send) {
    for (
      let node = send.parentElement;
      node && node !== document.body;
      node = node.parentElement
    ) {
      const bodies = node.querySelectorAll(editors);
      if (bodies.length > 1) return;
      if (bodies.length === 1 && node.querySelectorAll(buttons).length === 1) {
        return {
          box: node,
          body: bodies[0],
          area: node.closest("[role=dialog],.M9,.ip") || node,
        };
      }
    }
  }
  function pixelId(img) {
    const prefix = origin + "/p/";
    for (let url of [
      img.src,
      img.getAttribute("data-src"),
      img.getAttribute("data-original-src"),
    ]) {
      if (!url) continue;
      try {
        url = decodeURIComponent(url);
      } catch {}
      const start = url.indexOf(prefix);
      if (start < 0) continue;
      const id = url
        .slice(start + prefix.length)
        .match(/^([0-9a-f]{32})\.gif(?:$|[?#&])/i)?.[1];
      if (id) return id;
    }
  }
  function draftKey(s) {
    const id =
      s.area.querySelector("input[name=draft],input[name=draftid]")?.value ||
      s.box.getAttribute("data-draft-id");
    if (
      !id ||
      !/^[\w:.-]{5,180}$/.test(id) ||
      /^(undefined|null|false)$/i.test(id)
    )
      return "";
    return account + ":" + id;
  }
  function remember(s) {
    if (!s.draft) return;
    if (s.enabled) skipped.delete(s.draft);
    else skipped.add(s.draft);
    rpc({ op: "skipDraft", draft: s.draft, off: !s.enabled });
  }
  let excluded = new Set(),
    footer = false;
  const notice = "Prefer no open tracking? Reply with “stop tracking”.";
  function addresses(s) {
    const recipients = new Set(integration.recipients(s.body));
    for (const e of s.area.querySelectorAll(
      "input[name=to],input[name=cc],input[name=bcc],[data-hovercard-id],[data-email],[email]",
    )) {
      if (s.body.contains(e)) continue;
      const value =
        e.value ||
        e.getAttribute("data-hovercard-id") ||
        e.getAttribute("data-email") ||
        e.getAttribute("email");
      for (const address of value
        ?.toLowerCase()
        .match(/[^<>\s,;()"]+@[^<>\s,;()"]+\.[^<>\s,;()"]+/g) || [])
        recipients.add(address);
    }
    return [...recipients];
  }
  function checkRecipients(s, recipients) {
    const blocked =
      excluded.size > 0 &&
      (!recipients.length ||
        recipients.some((address) => excluded.has(address)));
    if (blocked !== s.blocked) {
      s.blocked = blocked;
      paint(s);
    }
  }
  function paint(s) {
    const label = s.enabled && !s.blocked ? "✓ Tracking" : "Tracking off";
    if (s.button.textContent !== label) s.button.textContent = label;
    s.button.disabled = !!s.blocked;
    s.button.title = s.blocked
      ? "Recipient excluded or unconfirmed. Check Quietpost privacy settings."
      : s.enabled
        ? "Turn off tracking for this email"
        : "Turn on tracking for this email";
    s.button.setAttribute("aria-label", s.button.title);
    s.button.setAttribute("aria-pressed", String(s.enabled && !s.blocked));
  }
  function reconcile(s) {
    if (excluded.size || s.blocked) checkRecipients(s, addresses(s));
    const key = draftKey(s);
    if (key && s.draft !== key) {
      s.draft = key;
      if (s.explicit) remember(s);
      else s.enabled = !skipped.has(key);
      paint(s);
    }
  }
  function install(send) {
    const pair = boxFor(send);
    if (!pair) return;
    const button = el("button", "qp-track");
    const s = {
      ...pair,
      send,
      button,
      enabled: choices.get(pair.body) ?? true,
      explicit: choices.has(pair.body),
    };
    states.set(send, s);
    reply(s.body);
    reconcile(s);
    paint(s);
    button.onmousedown = (e) => e.preventDefault();
    button.onclick = (e) => {
      e.preventDefault();
      e.stopPropagation();
      if (!e.isTrusted) return;
      reconcile(s);
      s.enabled = !s.enabled;
      s.explicit = true;
      choices.set(s.body, s.enabled);
      remember(s);
      paint(s);
      if (!s.enabled) {
        if (!byBody.get(s.body)?.confirmed) cancel(byBody.get(s.body));
        removePixels(s);
      }
    };
    const group = send.closest(".btC") || send.parentElement;
    if (group && !group.contains(s.body) && group.matches("td,.btC"))
      group.append(button);
    else send.insertAdjacentElement("afterend", button);
    s.body.addEventListener("input", () => reconcile(s), {
      signal: (s.listener = new AbortController()).signal,
    });
    return s;
  }
  function changed(body) {
    body.dispatchEvent(new Event("input", { bubbles: true }));
  }
  function removePixels(s, notify = true) {
    let dirty = false;
    for (const img of s.body.querySelectorAll("img")) {
      if (pixelId(img)) {
        img.remove();
        dirty = true;
      }
    }
    for (const node of s.body.querySelectorAll("[data-quietpost-notice]")) {
      if (node.textContent === notice) {
        node.remove();
        dirty = true;
      }
    }
    if (dirty && notify) changed(s.body);
    return dirty;
  }
  // Only a random ID is reserved before confirmation. Keep attempts
  // attached to a specific editor, even when two identical drafts are open.
  const attempts = new Map(),
    byBody = new WeakMap(),
    replySeen = new WeakSet();
  const notices = new WeakMap();
  let lastAck;
  function cancel(a) {
    if (!a || a.cancelled || !attempts.has(a.id)) return;
    a.cancelled = true;
    attempts.delete(a.id);
    if (byBody.get(a.body) === a) {
      byBody.delete(a.body);
      if (a.body.isConnected) removePixels(a);
    }
    rpc({ op: a.confirmed ? "undo" : "cancel", id: a.id, scope: a.scope });
  }
  function identify(a, thread, messageId) {
    if (!a || a.cancelled || !a.confirmed || (!thread && !messageId)) return;
    rpc({
      op: "identify",
      scope: a.scope,
      id: a.id,
      threads: thread ? [thread] : [],
      messageId,
    });
  }
  function confirm(a, confirmation) {
    if (
      !a ||
      a.cancelled ||
      a.confirmed ||
      a.scope !== account ||
      !attempts.has(a.id)
    )
      return;
    a.confirmed = true;
    rpc({
      op: "send",
      id: a.id,
      scope: a.scope,
      threads: a.threads,
      subject: a.subject,
      to: a.to,
      recipients: a.recipients,
      sdkThread: a.sdkThread,
      confirmation,
    });
  }
  function reply(body, thread) {
    if (
      !origin ||
      !body ||
      body.closest("[role=dialog]") ||
      replySeen.has(body)
    )
      return;
    const threads = thread ? [thread] : rowTools.conversation(body);
    if (!threads.length) return;
    replySeen.add(body);
    rpc({ op: "localView", kind: "reply", threads });
  }
  function prepare(body, view) {
    if (!body || !origin) return;
    const state = [...states.values()].find((s) => s.body === body);
    if (!state) return byBody.get(body);
    const a = record(state);
    if (a) {
      a.sdk = true;
      try {
        a.subject = view.getSubject() || a.subject;
        const thread = view.getThreadID();
        if (thread) {
          a.threads = [thread];
          a.sdkThread = true;
        }
      } catch {
        /* New conversations have no thread before send. */
      }
    }
    return a;
  }
  function scanNotices() {
    for (const el of document.querySelectorAll(
      "[role=alert], [role=status], .bAq .vh",
    )) {
      if (
        el.closest(".a3s,[contenteditable=true],.qp-panel") ||
        !el.getClientRects().length
      )
        continue;
      const text = el.textContent.trim().replace(/\s+/g, " ");
      if (notices.get(el) === text) continue;
      notices.set(el, text);
      if (/^Sending undone\b/i.test(text)) {
        if (lastAck && Date.now() - lastAck.started < 60000) cancel(lastAck);
        lastAck = null;
        continue;
      }
      if (!/^Message sent(?:[.!\s]|Undo|View message|$)/i.test(text)) continue;
      const recent = [...attempts.values()].filter(
        (a) => !a.ack && Date.now() - a.started < 45000,
      );
      if (recent.length !== 1) {
        lastAck = null;
        continue;
      }
      const a = recent[0];
      a.ack = true;
      lastAck = a;
      // A toast is a fallback only. Never resolve two editors by send order.
      if (!a.confirmed)
        setTimeout(
          () => {
            if (!a.body.isConnected && !a.confirmed) confirm(a, "gmail");
          },
          a.sdk ? 1800 : 150,
        );
    }
  }
  function record(s) {
    if (
      !origin ||
      !chrome.runtime?.id ||
      !s?.body.isConnected ||
      rowTools.scope() !== account
    )
      return;
    const previous = byBody.get(s.body);
    reconcile(s);
    const recipients = addresses(s);
    checkRecipients(s, recipients);
    if (!s.enabled || s.blocked) {
      if (!previous?.confirmed) cancel(previous);
      removePixels(s);
      return;
    }
    if (previous && !previous.cancelled && Date.now() - previous.started < 600)
      return previous;
    lastAck = null;
    if (previous && !previous.confirmed) cancel(previous);

    scanNotices();
    removePixels(s, false);
    const id = crypto.randomUUID().replaceAll("-", "");
    rpc({ op: "prepare", id });
    if (footer) {
      const line = el("div", "", notice);
      line.dataset.quietpostNotice = "1";
      line.style.cssText = "font-size:12px;color:#5f6368;margin-top:12px";
      s.body.append(line);
    }
    const img = el("img");
    img.width = img.height = 1;
    img.alt = "";
    img.style.cssText = "width:1px;height:1px;border:0";
    img.referrerPolicy = "no-referrer";
    img.src = origin + "/p/" + id + ".gif";
    s.body.append(img);
    changed(s.body);
    const subject =
      s.area.querySelector("input[name=subjectbox],input[name=subject]")
        ?.value ||
      document.querySelector("h2.hP")?.textContent ||
      "";
    const a = {
      id,
      subject,
      to: recipients.join(", "),
      recipients,
      scope: account,
      started: Date.now(),
      body: s.body,
      threads: s.area.closest("[role=dialog]")
        ? []
        : rowTools.conversation(s.body),
    };
    attempts.set(id, a);
    byBody.set(s.body, a);
    setTimeout(() => {
      attempts.delete(id);
      if (byBody.get(a.body) === a) byBody.delete(a.body);
    }, 120000);
    return a;
  }
  document.addEventListener(
    "click",
    (e) => {
      if (e.button !== 0 || !e.isTrusted) return;
      const send = e.target.closest?.(buttons);
      if (origin && send && !send.closest(".a3s,[contenteditable=true]"))
        record(states.get(send) || install(send));
    },
    true,
  );
  document.addEventListener(
    "keydown",
    (e) => {
      if (e.key !== "Enter" || !e.isTrusted || e.repeat) return;
      if (e.ctrlKey || e.metaKey) scan();
      for (const s of states.values())
        if (
          s.send.contains(e.target) ||
          ((e.ctrlKey || e.metaKey) && s.box.contains(e.target))
        )
          record(s);
    },
    true,
  );

  const date = (ms) =>
    ms
      ? new Date(ms).toLocaleString(undefined, {
          month: "short",
          day: "numeric",
          hour: "numeric",
          minute: "2-digit",
        })
      : "—";
  const label = (r) =>
    r.count ? r.count + " likely open" + (r.count === 1 ? "" : "s") : r.status;
  const names = {
    quoted: "Possible quoted copy",
    auto: "Automated",
    likely: "Likely open",
    uncertain: "Uncertain",
    self: "Possible self-view",
    repeat: "Repeat request",
  };
  const css = new CSSStyleSheet();
  css.replaceSync(
    [
      "*{box-sizing:border-box} button,input{font:inherit;color:inherit} button{cursor:pointer;border:0;background:none;padding:0;text-align:left}",
      "button:focus-visible,input:focus-visible{outline:2px solid var(--qp-blue);outline-offset:-2px} h2,p{margin:0}",
      '.card,.panel{font:13px/1.5 "Google Sans",Arial,sans-serif;background:#fff;color:var(--qp-ink);letter-spacing:normal;text-align:left}',
      ".card{border:1px solid var(--qp-line);border-radius:12px;padding:14px;max-width:650px;margin:4px 0 12px}",
      ".stats{display:grid;grid-template-columns:1fr 1fr;gap:12px;padding:12px;border-radius:9px;background:var(--qp-surface);margin:10px 0}",
      "small,.hint{font-size:12px;color:var(--qp-muted)} b{display:block;font-weight:600} .log{max-height:250px;overflow:auto;overscroll-behavior:contain}",
      ".line{border-top:1px solid var(--qp-line);padding:10px 0} .bar{display:flex;justify-content:space-between;align-items:center;gap:10px}",
      ".act{color:var(--qp-deep);font-weight:600;font-size:12px;padding:6px 8px;border-radius:8px}.act:hover,.row:hover{background:var(--qp-soft)}",
      ".panel{height:100%;box-shadow:0 8px 40px #132b4b2b;border:1px solid var(--qp-line);border-radius:17px;display:flex;flex-direction:column;overflow:hidden}",
      ".head{padding:18px 18px 12px;border-bottom:1px solid var(--qp-line)} h2{font-size:19px;letter-spacing:-.4px;font-weight:550}",
      "input{display:block;width:100%;background:var(--qp-surface);border:1px solid var(--qp-line);border-radius:10px;margin:12px 0 0;padding:9px 12px}",
      ".rows{overflow:auto;overscroll-behavior:contain;flex:1;padding:0 12px 14px}.row{border-bottom:1px solid var(--qp-line);width:100%;padding:14px 8px}",
      ".row b,.to{display:block;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}.to{color:var(--qp-muted);margin:2px 0 8px}.row[aria-expanded=true]{background:var(--qp-surface)}",
      ".pill{font-size:12px;font-weight:550;background:var(--qp-soft);color:var(--qp-deep);border-radius:8px;padding:3px 8px}.pill[data-qp-count='0']{background:var(--qp-zero-soft);color:var(--qp-zero)}.pill[data-qp-count='1']{background:var(--qp-one-soft);color:var(--qp-one)}",
      ".empty{padding:24px 10px;color:var(--qp-muted)}.row .bar small{white-space:nowrap}.panel footer{padding:10px 16px;border-top:1px solid var(--qp-line);overflow-wrap:anywhere}.panel footer .bar{margin-top:4px}.panel footer .act{padding:4px 0}",
    ].join("\n"),
  );
  function shadow(host) {
    const root = host.attachShadow({ mode: "closed" });
    root.adoptedStyleSheets = [css];
    for (const type of ["click", "mousedown", "keydown", "keyup", "keypress"])
      root.addEventListener(type, (e) => e.stopPropagation());
    return root;
  }
  function action(title, fn) {
    const b = el("button", "act", title);
    b.onclick = (e) => {
      if (e.isTrusted) fn(e);
    };
    return b;
  }
  function bar(...children) {
    const row = el("div", "bar");
    row.append(...children);
    return row;
  }
  async function refresh(button) {
    if (button.disabled) return;
    button.disabled = true;
    button.textContent = "Checking…";
    const r = await rpc({ op: "refresh" });
    button.disabled = false;
    button.textContent = r?.ok ? "Refresh" : "Offline · Retry";
    update();
  }
  function applyCount(node, r) {
    if (!r.count && r.status === "Sync pending") delete node.dataset.qpCount;
    else node.dataset.qpCount = r.count;
    return node;
  }
  function details(r) {
    const card = el("section", "card"),
      stats = el("div", "stats"),
      log = el("div", "log");
    card.append(
      bar(
        applyCount(el("b", "pill", label(r)), r),
        action("Refresh", (e) => refresh(e.currentTarget)),
      ),
    );
    for (const [k, v] of [
      ["First likely open", date(r.first)],
      ["Last likely open", date(r.latest)],
      ["Uncertain", r.uncertain],
      ["Filtered", r.filtered],
    ]) {
      const field = el("div");
      field.append(el("small", "", k), el("b", "", v));
      stats.append(field);
    }
    card.append(
      stats,
      el(
        "p",
        "hint",
        (r.confirmation ? "Gmail confirmed send " : "Send pressed ") +
          date(r.sent),
      ),
    );
    if (r.replied)
      card.append(el("p", "hint", "Reply observed · " + date(r.replied)));
    if (r.bounced)
      card.append(
        el("p", "hint", "Possible delivery failure · " + date(r.bounced)),
      );
    if (r.optedOut) card.append(el("p", "hint", "Tracking opt-out received"));
    if (!r.events.length)
      card.append(
        el(
          "p",
          "empty",
          r.status === "Sync pending"
            ? "Waiting for the tracking service."
            : "No image requests recorded yet.",
        ),
      );
    for (const e of [...r.events].reverse()) {
      const item = el("div", "line"),
        time = el("small", "", date(e.stamp));
      time.title = new Date(e.stamp).toLocaleString();
      item.append(
        bar(el("b", "", names[e.type]), time),
        el("div", "hint", e.why),
      );
      log.append(item);
    }
    card.append(
      log,
      el("small", "", "Image requests can’t confirm who read a message."),
    );
    return card;
  }
  const launcher = el("button", "qp-launch", "Quietpost");
  launcher.title = "View email opens in Gmail";
  launcher.setAttribute("aria-expanded", "false");
  launcher.onclick = (e) => {
    if (e.isTrusted) toggle();
  };
  let panel, timer;
  function openRows(ids) {
    if (!panel) toggle(false);
    panel.only = new Set(ids);
    panel.input.value = "";
    panel.expanded = ids[0];
    panel.all.hidden = false;
    loadList();
    rpc({ op: "refresh" });
  }
  function toggle(refreshNow = true) {
    if (panel) {
      panel.host.remove();
      panel = null;
      launcher.setAttribute("aria-expanded", "false");
      launcher.focus();
      return;
    }
    const host = el("div", "qp-panel"),
      root = shadow(host),
      box = el("section", "panel");
    const header = el("div", "head"),
      input = el("input"),
      rows = el("div", "rows"),
      status = el("div", "hint", "Loading saved activity…");
    box.setAttribute("role", "dialog");
    box.setAttribute("aria-label", "Quietpost activity");
    input.type = "search";
    input.placeholder = "Search subject or recipient";
    input.setAttribute("aria-label", input.placeholder);
    const all = action("← All tracked mail", () => {
      panel.only = null;
      panel.expanded = null;
      panel.input.value = "";
      all.hidden = true;
      renderList();
    });
    all.hidden = true;
    header.append(
      bar(
        el("h2", "", "Quietpost"),
        bar(
          action("Refresh", (e) => refresh(e.currentTarget)),
          action("Close", toggle),
        ),
      ),
      status,
      all,
      input,
    );
    const footer = el("footer", "hint", account + " · Last 30 days");
    const gmailSync = action("Gmail sync", () =>
      rpc({ op: "settings", page: "gmail" }),
    );
    footer.append(
      bar(
        gmailSync,
        action("Privacy", () => rpc({ op: "settings" })),
      ),
    );
    box.append(header, rows, footer);
    root.append(box);
    document.body.append(host);
    launcher.setAttribute("aria-expanded", "true");
    panel = { host, rows, input, status, gmailSync, all, list: [], version: 0 };
    root.addEventListener("keydown", (e) => {
      if (e.key === "Escape") {
        e.preventDefault();
        toggle();
      }
    });
    input.oninput = renderList;
    input.focus();
    if (refreshNow) {
      loadList();
      rpc({ op: "refresh" });
    }
  }
  async function loadList() {
    const p = panel;
    if (!p) return;
    const version = ++p.version;
    const result = await rpc({ op: "list" });
    if (panel !== p || p.version !== version) return;
    if (!result?.rows) {
      p.status.textContent = "Unavailable · Reload Gmail to retry";
      return;
    }
    p.gmailSync.textContent = result.mailbox?.error
      ? "Gmail sync · Check settings"
      : result.mailbox
        ? "Gmail sync · On"
        : "Gmail sync";
    p.gmailSync.title = result.mailbox?.lastSync
      ? "Last Gmail check · " + date(result.mailbox.lastSync)
      : "Optional reply and bounce checks";
    p.list = result.rows;
    p.status.textContent = result.problem
      ? "Offline · Saved activity"
      : p.list.length +
        " tracked · " +
        (result.lastSync
          ? "Updated " + date(result.lastSync)
          : "Checking for updates…");
    renderList();
  }
  function renderList() {
    const p = panel;
    if (!p) return;
    const query = p.input.value.trim().toLowerCase();
    const rows = p.list.filter(
      (r) =>
        (!p.only || p.only.has(r.id)) &&
        (r.subject + " " + r.to).toLowerCase().includes(query),
    );
    const fragment = document.createDocumentFragment();
    if (!rows.length)
      fragment.append(
        el(
          "p",
          "empty",
          query
            ? "No matching mail."
            : "Tracked messages appear here after you press Send.",
        ),
      );
    for (const r of rows) {
      const row = el("button", "row");
      row.setAttribute("aria-expanded", String(p.expanded === r.id));
      row.append(
        el("b", "", r.subject || "(No subject)"),
        el("span", "to", r.to || "Recipient unavailable"),
        bar(
          applyCount(el("span", "pill", label(r)), r),
          el("small", "", date(r.sent)),
        ),
      );
      if (r.replied || r.bounced)
        row.append(
          el(
            "small",
            "hint",
            r.bounced ? "Possible delivery failure" : "Reply observed",
          ),
        );
      row.onclick = (e) => {
        if (!e.isTrusted) return;
        p.expanded = p.expanded === r.id ? null : r.id;
        renderList();
        p.rows
          .querySelector("[aria-expanded=true]")
          ?.scrollIntoView({ block: "nearest" });
      };
      fragment.append(row);
      if (p.expanded === r.id) {
        const slot = el("div", "", "Loading…");
        fragment.append(slot);
        rpc({ op: "details", id: r.id }).then((d) => {
          if (slot.isConnected)
            slot.replaceChildren(
              d?.events ? details(d) : "History unavailable",
            );
        });
      }
    }
    p.rows.replaceChildren(fragment);
  }
  function expanded(element, meta) {
    if (
      !origin ||
      document.hidden ||
      meta.sender !== account ||
      !element.isConnected
    )
      return;
    if (meta.messageId)
      rpc({ op: "localView", kind: "expand", messageId: meta.messageId });
    for (const entry of receipts.values())
      if (!entry.quote && element.contains(entry.img))
        badge(entry, true, "expand");
    schedule();
  }
  async function badge(entry, view = false, kind = "view") {
    if (entry.quote) return;
    const meta = integration.messageRefs(entry.img);
    const ownCopy = meta.sender === account;
    if (view && ownCopy && meta.messageId)
      confirm(attempts.get(entry.id), "copy");
    const version = ++entry.version;
    const r = await rpc({
      op: view ? "view" : entry.open ? "details" : "status",
      id: entry.id,
      scope: rowTools.scope(),
      threads: meta.thread ? [meta.thread] : rowTools.conversation(entry.img),
      messageId: meta.messageId,
      ownCopy,
      kind,
    });
    if (
      version !== entry.version ||
      !entry.img.isConnected ||
      receipts.get(entry.img) !== entry
    )
      return;
    if (!r?.status) {
      entry.box?.remove();
      entry.box = null;
      return;
    }
    if (!entry.box?.isConnected) {
      const body = entry.img.closest(".a3s,[data-message-body]");
      if (!body?.parentElement || body.closest("[contenteditable=true]"))
        return;
      const box = el("div", "qp-result"),
        chip = el("button", "qp-receipt"),
        slot = el("div", "qp-details");
      chip.onclick = (e) => {
        e.stopPropagation();
        e.preventDefault();
        if (!e.isTrusted) return;
        entry.open = !entry.open;
        chip.setAttribute("aria-expanded", String(entry.open));
        slot.hidden = !entry.open;
        if (entry.open) {
          badge(entry);
          rpc({ op: "refresh" });
        }
      };
      entry.root = shadow(slot);
      entry.chip = chip;
      entry.box = box;
      entry.slot = slot;
      box.append(chip, slot);
      body.after(box);
    }
    entry.slot.hidden = !entry.open;
    entry.chip.setAttribute("aria-expanded", String(!!entry.open));
    const text =
      "Quietpost  ·  " +
      label(r) +
      (r.latest ? "  ·  " + date(r.latest) : "") +
      (entry.open ? "  ▴" : "  ▾");
    if (entry.chip.textContent !== text) entry.chip.textContent = text;
    applyCount(entry.chip, r);
    entry.chip.title = "Show open history for this message";
    if (entry.open && r.events) entry.root.replaceChildren(details(r));
  }
  function update() {
    clearTimeout(timer);
    timer = setTimeout(() => {
      if (document.hidden) return;
      rowTracker?.load();
      if (panel) loadList();
      for (const entry of receipts.values()) if (!entry.quote) badge(entry);
    }, 120);
  }
  function placeLauncher() {
    // InboxSDK can insert or rebuild the Snov.io button after Gmail renders.
    // Mount beside its wrapper, never inside its clickable area or search form.
    const snov = document
      .querySelector('header .snv_btn, [role="banner"] .snv_btn')
      ?.closest(".inboxsdk__appButton");
    if (snov) {
      launcher.classList.remove("qp-float");
      if (launcher.nextElementSibling !== snov) snov.before(launcher);
      return;
    }
    // Without Snov.io, find the flexible search column in the header toolbar.
    const search = document.querySelector(
      'header [role="search"], [role="banner"] [role="search"]',
    );
    for (
      let column = search;
      column && !column.matches('header,[role="banner"]');
      column = column.parentElement
    ) {
      const parent = column.parentElement;
      if (!parent || parent.closest("form")) continue;
      const style = getComputedStyle(parent);
      if (
        !style.display.includes("flex") ||
        !style.flexDirection.startsWith("row")
      )
        continue;
      if (
        getComputedStyle(column).flexGrow === "0" &&
        !parent.matches('header,[role="banner"]')
      )
        continue;
      launcher.classList.remove("qp-float");
      if (column.nextElementSibling !== launcher) column.after(launcher);
      return;
    }
    launcher.classList.add("qp-float");
    if (launcher.parentElement !== document.body)
      document.body.append(launcher);
  }
  function scan() {
    queued = false;
    if (!document.body || stopped) return;
    if (!chrome.runtime?.id) {
      shutdown();
      return;
    }
    const identity = rowTools.scope();
    if (identity !== account) {
      switchAccount(identity);
      return;
    }
    if (!origin) return;
    launcher.title = integration.active()
      ? "View email opens · InboxSDK connected"
      : "View email opens · Gmail fallback";
    scanNotices();
    rowTracker?.syncRows();
    placeLauncher();
    for (const [send, s] of states) {
      if (!send.isConnected || !s.body.isConnected || !s.button.isConnected) {
        s.listener.abort();
        s.button.remove();
        states.delete(send);
      } else {
        reconcile(s);
        reply(s.body);
      }
    }
    for (const send of document.querySelectorAll(buttons)) {
      if (!states.has(send) && !send.closest(".a3s,[contenteditable=true]"))
        install(send);
    }
    for (const [img, entry] of receipts) {
      if (
        !img.isConnected ||
        pixelId(img) !== entry.id ||
        img.closest("[contenteditable=true]")
      ) {
        entry.box?.remove();
        receipts.delete(img);
      } else {
        const shown = visible(img);
        if (shown && !entry.visible && !entry.quote)
          badge(entry, true, "expand");
        entry.visible = shown;
      }
    }
    for (const img of document.querySelectorAll(
      ".a3s img,[data-message-body] img",
    )) {
      if (receipts.has(img) || img.closest("[contenteditable=true]")) continue;
      const id = pixelId(img);
      if (!id) continue;
      const entry = {
        id,
        img,
        version: 0,
        visible: visible(img),
        quote: !!img.closest("blockquote,.gmail_quote,.gmail_quote_container"),
      };
      receipts.set(img, entry);
      if (!entry.quote) badge(entry, entry.visible);
    }
  }
  function visible(img) {
    const body = img.closest(".a3s,[data-message-body]");
    return (
      !document.hidden &&
      !!body?.getClientRects().length &&
      !body.closest("[aria-hidden=true],[hidden]") &&
      getComputedStyle(body).visibility !== "hidden"
    );
  }
  function schedule() {
    if (!queued && !stopped) {
      queued = true;
      setTimeout(scan, 100);
    }
  }
  chrome.runtime.onMessage.addListener((msg, sender, reply) => {
    if (msg.op === "pairingLost") {
      switchAccount(account);
      return;
    }
    if (msg.op === "toggleActivity" && document.body && origin) {
      toggle();
      reply(true);
    }
    if (msg.op === "preferencesChanged")
      rpc({ op: "preferences" }).then((r) => {
        if (!r?.excluded) return;
        excluded = new Set(r.excluded);
        footer = r.footer;
        schedule();
      });
    if (msg.op === "activityChanged") update();
  });
  const observer = new MutationObserver((changes) => {
    if (
      changes.some(
        (c) =>
          c.type !== "attributes" ||
          (!c.target.matches(".qp-track,.qp-launch,.qp-receipt,.qp-opens") &&
            (!["style", "class", "aria-hidden", "aria-expanded"].includes(
              c.attributeName,
            ) ||
              c.target.matches(
                ".a3s,.adn,.h7,.kv,.gs,.ii,.zA,[data-message-id],[data-legacy-message-id],[data-message-body],[role=alert],[role=status]",
              ) ||
              c.target.querySelector(".a3s,[data-message-body]"))),
      )
    )
      schedule();
  });
  const fastSync = setInterval(() => {
    if (!document.hidden && origin) rpc({ op: "foreground" });
  }, 15000);
  function cleanup() {
    origin = null;
    clearTimeout(timer);
    rowTracker?.dispose();
    rowTracker = null;
    if (panel) toggle();
    launcher.remove();
    for (const s of states.values()) {
      s.listener.abort();
      s.button.remove();
    }
    for (const entry of receipts.values()) entry.box?.remove();
    states.clear();
    receipts.clear();
    skipped.clear();
    for (const a of attempts.values()) a.cancelled = true;
    attempts.clear();
    lastAck = null;
  }
  function shutdown() {
    if (stopped) return;
    stopped = true;
    observer.disconnect();
    clearInterval(fastSync);
    cleanup();
  }
  let generation = 0;
  async function switchAccount(identity) {
    const current = ++generation;
    cleanup();
    account = identity;
    if (!identity) return;
    const result = await rpc({ op: "origin" });
    if (stopped || current !== generation) return;
    if (!result?.origin) {
      setTimeout(() => {
        if (!stopped && current === generation) switchAccount(rowTools.scope());
      }, 3000);
      return;
    }
    origin = result.origin;
    excluded = new Set(result.excluded || []);
    footer = result.footer;
    for (const key of result.skipped || []) skipped.add(key);
    rowTracker = rowTools.start(rpc, openRows);
    schedule();
  }
  document.addEventListener("visibilitychange", () => {
    if (!document.hidden) {
      schedule();
      update();
      if (origin) rpc({ op: "foreground" });
    }
  });
  observer.observe(document, {
    childList: true,
    subtree: true,
    attributes: true,
    characterData: true,
    attributeFilter: [
      "src",
      "data-src",
      "data-original-src",
      "contenteditable",
      "data-thread-id",
      "data-legacy-thread-id",
      "data-draft-id",
      "value",
      "aria-label",
      "aria-expanded",
      "aria-hidden",
      "hidden",
      "style",
      "class",
    ],
  });
  integration
    .connect({
      prepare,
      confirm,
      identify,
      cancel,
      reply,
      expanded,
      matchResponse: (meta) =>
        origin &&
        rowTools.scope() === account &&
        rpc({ op: "matchResponse", ...meta }),
      response: (meta) => {
        if (origin && rowTools.scope() === account)
          rpc({ op: "response", ...meta });
      },
      forBody: (body) => byBody.get(body),
      schedule,
    })
    .catch(schedule);
  schedule();
})();
