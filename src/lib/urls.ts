// ── Pull every link out of whatever was pasted or shared ────
// Accepts links separated by spaces, commas or new lines, and share text like "Look at this https://…"
const URL_G = /https?:\/\/[^\s<>"')\],]+/gi

export function parseUrls(input: string): string[] {
  const found = (input.match(URL_G) ?? []).map((u) => u.replace(/[.;:!?]+$/, ""))
  return [...new Set(found)]
}
