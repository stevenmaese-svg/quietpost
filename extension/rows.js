// Shared by the isolated Gmail content scripts. All matching stays in Chrome.
globalThis.QuietpostRows = (() => {
  const normalize = (s) =>
    String(s || "")
      .normalize("NFKC")
      .replace(/[\u200B-\u200F\uFEFF]/g, "")
      .trim()
      .replace(/^(?:(?:re|fw|fwd)\s*:\s*)+/i, "")
      .replace(/\s+/g, " ")
      .toLowerCase();
  function addresses(s) {
    return [
      ...new Set(
        (String(s || "").match(/[^\s<>,;"]+@[^\s<>,;"]+/g) || []).map((v) =>
          v.toLowerCase(),
        ),
      ),
    ];
  }
  function scope() {
    return globalThis.QuietpostGmail?.headerAccount() || "";
  }
  const idFields = [
    "data-legacy-thread-id",
    "data-thread-id",
    "data-thread-perm-id",
  ];
  function ids(node) {
    if (!node) return [];
    const out = new Set();
    const take = (n) => {
      if (!n) return;
      for (const name of idFields) {
        const val = n.getAttribute(name)?.replace(/^#/, "");
        if (
          val &&
          /^(?:thread-[af]:[\w-]+|[a-f\d]{12,20}|[A-Za-z0-9_-]{20,100})$/i.test(
            val,
          )
        )
          out.add(val);
      }
    };
    take(node);
    for (const name of idFields) take(node.querySelector("[" + name + "]"));
    return [...out];
  }
  function conversation(node) {
    const outer = node.closest(".nH.if,.AO,[role=main]");
    const header = outer?.querySelector("h2.hP,[data-thread-perm-id].hP");
    return [
      ...new Set([
        ...ids(
          node.closest(
            "[data-thread-perm-id],[data-legacy-thread-id],[data-thread-id]",
          ),
        ),
        ...ids(header),
        ...ids(header?.parentElement),
      ]),
    ];
  }
  function match(rows, records, sentBox) {
    const results = new Map(),
      tentative = new Map();
    const byId = new Map(),
      bySubject = new Map();
    function push(map, k, v) {
      if (!map.has(k)) map.set(k, []);
      map.get(k).push(v);
    }
    for (const r of records) {
      for (const id of r.threads || []) push(byId, id, r);
      const subject = normalize(r.subject);
      if (subject) push(bySubject, subject, r);
    }
    for (const row of rows) {
      const found = new Set(row.ids.flatMap((id) => byId.get(id) || []));
      if (found.size) results.set(row, found);
      const subject = normalize(row.subject);
      if (!subject || !Number.isFinite(row.time)) continue;
      const candidates = (bySubject.get(subject) || []).filter((r) => {
        if ((r.threads || []).length && row.ids.length) return false;
        const to = addresses(r.to),
          same = to.some((v) => row.addresses.includes(v));
        if (to.length && row.addresses.length && !same) return false;
        if (!sentBox && !same) return false;
        // Gmail normally shows minute precision. Never match by subject alone.
        const delta = Math.floor(row.time / 60000) - Math.floor(r.sent / 60000);
        return delta === 0 || (same && delta === 1 && r.sent % 60000 >= 45000);
      });
      if (candidates.length === 1) push(tentative, candidates[0], row);
    }
    for (const [record, possible] of tentative) {
      if (possible.length !== 1) continue;
      const row = possible[0];
      if (!results.has(row)) results.set(row, new Set());
      results.get(row).add(record);
    }
    return results;
  }
  function rowData(node) {
    // Gmail repeats the thread ID inside a hidden .afn in the sender cell.
    // A comma-separated selector would pick that copy first in document order.
    const subject =
      node.querySelector(".a4W .y6 .bog") ||
      node.querySelector(".y6 .bog, .y6 [data-thread-id], .bog") ||
      node.querySelector(".a4W [data-legacy-thread-id][data-thread-id]");
    if (!subject || subject.closest(".afn,[contenteditable=true],.a3s")) return;
    // Keep the count outside the clipped label/subject strip in split view.
    const strip = subject.closest(".a4W > .xS");
    const threadIds = ids(subject);
    const time = node.querySelector(
      ".xW [title],td.xW[title],time[datetime],[data-time]",
    );
    const raw =
      time?.getAttribute("datetime") ||
      time?.getAttribute("title") ||
      time?.getAttribute("data-time") ||
      "";
    const stamp = /^\d{13}$/.test(raw)
      ? Number(raw)
      : Date.parse(
          raw.replace(/[\u202F\u00A0]/g, " ").replace(/\s+at\s+/i, " "),
        );
    const contact = Array.from(
      node.querySelectorAll("[email],[data-hovercard-id]"),
      (el) => el.getAttribute("email") || el.getAttribute("data-hovercard-id"),
    ).join(" ");
    return {
      node,
      subject: subject.textContent,
      anchor: strip || subject,
      addresses: addresses(contact),
      time: stamp,
      ids: [
        ...new Set(
          [
            ...(threadIds.length ? threadIds : ids(node)),
            globalThis.QuietpostGmail?.rowId(node),
          ].filter(Boolean),
        ),
      ],
    };
  }
  function start(rpc, open) {
    let records = [],
      serial = 0;
    const active = new Map(),
      learned = new Set();
    function syncRows() {
      const rows = [...document.querySelectorAll("tr.zA,[role=row].zA")]
        .map(rowData)
        .filter(Boolean);
      const found = match(
        rows,
        records,
        /^#sent(?:[/?]|$)/.test(location.hash),
      );
      const used = new Set();
      for (const [row, set] of found) {
        const items = [...set].sort((a, b) => b.sent - a.sent);
        const total = items.reduce((n, r) => n + r.count, 0);
        const unsure = items.reduce((n, r) => n + r.uncertain, 0);
        const last = Math.max(...items.map((r) => r.latest || 0));
        const pending = items.some((r) => r.status === "Sync pending");
        const ids = items.map((r) => r.id);
        used.add(row.node);
        let b = active.get(row.node);
        if (!b) {
          b = document.createElement("button");
          b.type = "button";
          b.className = "qp-opens";
          for (const name of [
            "pointerdown",
            "mousedown",
            "mouseup",
            "keydown",
            "keyup",
          ])
            b.addEventListener(name, (e) => e.stopPropagation());
          active.set(row.node, b);
        }
        b.onclick = (e) => {
          e.preventDefault();
          e.stopPropagation();
          if (e.isTrusted) open(ids);
        };
        const text = pending && !total ? "…" : String(total);
        if (b.textContent !== text) b.textContent = text;
        if (b.dataset.qpCount !== String(total)) b.dataset.qpCount = total;
        const style = total
          ? "opened"
          : pending
            ? "pending"
            : unsure
              ? "uncertain"
              : "waiting";
        if (b.dataset.state !== style) b.dataset.state = style;
        const description =
          "Quietpost · " +
          total +
          (total === 1 ? " likely open" : " likely opens") +
          (pending ? " · Sync pending" : "") +
          " · " +
          unsure +
          " uncertain" +
          (last
            ? "\nLast likely open " + new Date(last).toLocaleString()
            : "") +
          "\n" +
          items.length +
          " tracked message" +
          (items.length === 1 ? "" : "s") +
          " · View activity";
        if (b.title !== description) {
          b.title = description;
          b.setAttribute("aria-label", description);
        }
        if (b.nextElementSibling !== row.anchor) row.anchor.before(b);
        for (const item of items) {
          if (item.threads?.length || !row.ids.length || learned.has(item.id))
            continue;
          // Only persist a match backed by both a recipient and a send time.
          if (!addresses(item.to).some((addr) => row.addresses.includes(addr)))
            continue;
          learned.add(item.id);
          rpc({
            op: "bindThread",
            id: item.id,
            threads: row.ids,
            scope: scope(),
          }).then((r) => {
            if (!r?.ok) learned.delete(item.id);
          });
        }
      }
      for (const [node, button] of active)
        if (!used.has(node)) {
          button.remove();
          active.delete(node);
        }
    }
    async function load() {
      const current = ++serial;
      const data = await rpc({ op: "list" });
      if (current !== serial || !data?.rows) return;
      records = data.rows;
      syncRows();
    }
    function navigate() {
      syncRows();
      load();
    }
    window.addEventListener("hashchange", navigate);
    load();
    return {
      syncRows,
      load,
      dispose() {
        serial++;
        window.removeEventListener("hashchange", navigate);
        for (const button of active.values()) button.remove();
        active.clear();
      },
    };
  }
  return { start, match, scope, conversation };
})();
