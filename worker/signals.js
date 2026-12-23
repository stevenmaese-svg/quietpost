// Reduce request metadata to one coarse category in memory. No IP or raw headers saved.
export function signal(headers, method) {
  const agent = (headers.get("user-agent") || "").slice(0, 512);
  const purpose = ["purpose", "sec-purpose", "x-purpose", "x-moz"]
    .map((k) => headers.get(k))
    .join(" ");
  if (method === "HEAD") return "head";
  if (/prefetch|prerender|preview/i.test(purpose)) return "prefetch";
  if (
    /proofpoint|mimecast|barracuda|safelinks|fireeye|messagelabs|urlscan|spamassassin|sophos|fortiguard|trendmicro|symantec|cisco ironport/i.test(
      agent,
    )
  )
    return "scanner";
  if (
    /bot\b|crawler|spider|slurp|curl\/|wget\/|python-requests|go-http-client|headlesschrome|phantomjs|scrapy|libwww-perl|preview|unfurl/i.test(
      agent,
    )
  )
    return "automated";
  // Known historical Gmail prefetch signature. A normal proxy fetch can be user initiated.
  if (
    agent.includes("Chrome/42.0.2311.135 Safari/537.36 Edge/12.246 Mozilla/5.0")
  )
    return "googlePrefetch";
  if (/GoogleImageProxy|ggpht\.com/i.test(agent)) return "google";
  if (/AppleMailPrivacyProtection|MailPrivacyProtection/i.test(agent))
    return "privacy";
  if (/^(Mozilla\/5\.0)?\s*$/i.test(agent)) return "sparse";
  if (/proxy|yahoo! slurp|yahoomail|via\.ggpht|thunderbirdproxy/i.test(agent))
    return "relay";
  if (/applemail|apple mail|com\.apple\.mail|^Mail\//i.test(agent))
    return "mail";
  if (
    /mozilla\/5\.0.+(safari|firefox|chrome|thunderbird)|microsoft outlook/i.test(
      agent,
    )
  )
    return "client";
  return "unknown";
}
