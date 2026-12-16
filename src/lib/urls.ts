// ── Pull every link out of whatever was pasted or shared ────
// Accepts links separated by spaces, commas or new lines, and share text like "Look at this https://…"
const URL_G = /https?:\/\/[^\s<>"')\],]+/gi

export function parseUrls(input: string): string[] {
  const found = (input.match(URL_G) ?? []).map((u) => u.replace(/[.;:!?…”’]+$/, ""))
  return [...new Set(found)]
}

// ── Same page, different spelling ────
// Tracking junk, #fragments, www. and trailing slashes don't change which page it is
const TRACKING = /^(utm_|fbclid|gclid|igshid|mc_|ref$|ref_|ito$|ocid$|cmpid$|ns_|source$)/i

export function normaliseUrl(raw: string): string {
  try {
    const u = new URL(raw)
    const kept = [...u.searchParams.entries()].filter(([k]) => !TRACKING.test(k)).sort(([a], [b]) => a.localeCompare(b))
    const query = kept.map(([k, v]) => `${k}=${v}`).join("&")
    return `${u.hostname.toLowerCase().replace(/^www\./, "")}${u.pathname.replace(/\/+$/, "")}${query ? `?${query}` : ""}`
  } catch {
    return raw.trim().toLowerCase()
  }
}
