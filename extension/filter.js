export const DAY = 86400000;
export const defaults = { alerts: "off", cooldown: 15, quietDays: 7 };
export const names = {
  likely: "Likely open",
  uncertain: "Uncertain",
  auto: "Automated",
  quoted: "Possible quoted copy",
  repeat: "Repeat request",
  self: "Possible self-view",
};
const known = {
  head: "Header check without an image download",
  prefetch: "Explicit prefetch or preview request",
  scanner: "Security scanner signature",
  automated: "Crawler, preview service or scripted client",
  googlePrefetch: "Known Gmail prefetch signature",
  privacy: "Privacy preload signature",
};
const ambiguous = {
  sparse: "Minimal client information, possibly a privacy relay",
  relay: "Image relay or proxy",
  mail: "Apple Mail may download images in the background",
  unknown: "Unrecognized client",
  google:
    "Google image proxy. It can fetch and cache images on behalf of a reader.",
};
export function classify(message) {
  const events = message.events,
    views = message.views || [];
  const prefetch = events.filter(
    (e) => e.signal === "googlePrefetch" && Math.abs(e.stamp - e.sent) <= 15000,
  );
  const proxies = events.filter((e) => e.signal === "google");
  let lastLikely = -Infinity;
  const lastUncertain = new Map();
  // Worker sequence is insertion order. Requests can arrive out of timestamp
  // order, especially across several Cloudflare locations.
  return [...events]
    .sort((a, b) => a.stamp - b.stamp || a.seq - b.seq)
    .map((e) => {
      const age = e.stamp - e.sent;
      const nearby = views.find((time) => Math.abs(time - e.stamp) <= 12000);
      let type, why;
      if (Object.hasOwn(known, e.signal)) {
        type = "auto";
        why = known[e.signal];
      } else if (nearby !== undefined) {
        type = "self";
        why =
          message.viewKinds?.[nearby] === "reply"
            ? "You opened a reply in this thread within 12 seconds"
            : message.viewKinds?.[nearby] === "expand"
              ? "You expanded this message within 12 seconds"
              : "You viewed this message in this Chrome profile within 12 seconds";
      } else if (e.quoted) {
        type = "quoted";
        why =
          "A newer message in this conversation loaded within five seconds through the same client category.";
      } else if (e.burst) {
        type = "uncertain";
        why =
          "Three or more different messages loaded in five seconds. Possible automated sweep.";
      } else if (age < 15000) {
        type = "uncertain";
        why =
          "Fetched within 15 seconds of Send. A scanner or preload may have caused this.";
      } else if (
        e.signal === "google" &&
        age >= 30000 &&
        prefetch.some((p) => e.stamp - p.stamp >= 30000) &&
        !proxies.some((p) => p !== e && Math.abs(e.stamp - p.stamp) < 30000)
      ) {
        type = "likely";
        why =
          "An isolated Google image proxy request followed a distinct Gmail preload by at least 30 seconds. This may indicate a read.";
      } else if (e.signal === "client") {
        type = "likely";
        why =
          "Delayed mail or browser request without a recognized automation signal";
      } else {
        type = "uncertain";
        why = ambiguous[e.signal] || ambiguous.unknown;
      }
      // Scanners, preloads, and uncertain requests must not mask the first
      // credible open. Group similar uncertain requests separately.
      if (type === "likely") {
        if (e.stamp - lastLikely < 30000) {
          type = "repeat";
          why = "Within 30 seconds of a likely open";
        } else lastLikely = e.stamp;
      } else if (type === "uncertain") {
        const key = e.signal + "|" + why;
        if (e.stamp - (lastUncertain.get(key) ?? -Infinity) < 30000) {
          type = "repeat";
          why = "Within 30 seconds of the same uncertain signal";
        } else lastUncertain.set(key, e.stamp);
      }
      return { ...e, type, why };
    });
}
export function summary(m) {
  const all = classify(m);
  const likely = all.filter((e) => e.type === "likely");
  const unsure = all.filter((e) => e.type === "uncertain");
  const status = m.pending
    ? "Sync pending"
    : likely.length
      ? names.likely
      : unsure.length
        ? names.uncertain
        : all.length
          ? "Filtered"
          : "No signal";
  return { all, likely, unsure, status };
}
export function shouldNotify(event, previous, lastAlert, prefs) {
  if (
    !event ||
    !["likely", "uncertain"].includes(event.type) ||
    prefs.alerts === "off"
  )
    return false;
  if (event.type !== "likely" && prefs.alerts !== "all") return false;
  if (lastAlert && event.stamp - lastAlert < prefs.cooldown * 60000)
    return false;
  if (
    prefs.alerts === "return" &&
    (!previous || event.stamp - previous.stamp < prefs.quietDays * DAY)
  )
    return false;
  return true;
}

// A sweep of at least three distinct messages in five seconds is suspicious,
// but can also be an inbox preview. Downgrade confidence without hiding events.
export function markBursts(messages) {
  const events = [...messages]
    .flatMap((m) => m.events.filter((e) => !e.quoted))
    .sort((a, b) => a.stamp - b.stamp);
  for (const event of events) delete event.burst;
  const counts = new Map();
  let start = 0,
    marked = 0;
  for (let i = 0; i < events.length; i++) {
    const e = events[i];
    counts.set(e.mid, (counts.get(e.mid) || 0) + 1);
    while (e.stamp - events[start].stamp > 5000) {
      const id = events[start++].mid;
      const count = counts.get(id) - 1;
      if (count) counts.set(id, count);
      else counts.delete(id);
    }
    if (counts.size >= 3) {
      marked = Math.max(start, marked);
      while (marked <= i) events[marked++].burst = true;
    }
  }
}

// Only confirmed thread IDs are safe here. A subject-based row guess can
// join unrelated messages and must never suppress an open.
export function reconcileEvents(messages) {
  const groups = new Map();
  for (const m of messages) {
    for (const e of m.events) {
      delete e.quoted;
      delete e.burst;
      if (
        Object.hasOwn(known, e.signal) ||
        e.stamp < e.sent ||
        m.views?.some((t) => Math.abs(t - e.stamp) <= 12000)
      )
        continue;
      for (const thread of m.verifiedThreads || []) {
        const key = JSON.stringify([m.scope, thread, e.signal]);
        if (!groups.has(key)) groups.set(key, []);
        groups.get(key).push({ e, m });
      }
    }
  }
  for (const group of groups.values()) {
    group.sort((a, b) => a.e.stamp - b.e.stamp);
    for (let i = 0; i < group.length; i++) {
      const { m, e } = group[i];
      for (
        let j = i + 1;
        j < group.length && group[j].e.stamp - e.stamp <= 5000;
        j++
      ) {
        const other = group[j];
        if (m.sent === other.m.sent || m.id === other.m.id) continue;
        (m.sent < other.m.sent ? e : other.e).quoted = true;
      }
    }
  }
  markBursts(messages);
}

export function responseTarget(messages, observation) {
  const { thread, stamp, sender, bounce, scope } = observation;
  if (
    !Number.isSafeInteger(stamp) ||
    stamp > Date.now() + 60000 ||
    !thread ||
    !sender ||
    sender === scope
  )
    return;
  const candidates = messages
    .filter(
      (m) =>
        m.scope === scope &&
        m.verifiedThreads?.includes(thread) &&
        m.sent < stamp &&
        (bounce || m.recipients?.includes(sender)),
    )
    .sort((a, b) => b.sent - a.sent);
  if (
    candidates.length > 1 &&
    (bounce || candidates[0].sent === candidates[1].sent)
  )
    return;
  return candidates[0];
}

// Keep API observations separate so disconnect removes them without
// erasing anything observed independently in the Gmail tab.
export function withGmail(m) {
  const api = m.gmail;
  if (!api?.thread || api.source !== m.messageId) return m;
  const result = {
    ...m,
    threads: [...new Set([api.thread, ...(m.threads || [])])],
  };
  for (const field of ["replied", "bounced"]) {
    if (api[field] && (!m[field] || api[field] < m[field]))
      result[field] = api[field];
  }
  return result;
}
