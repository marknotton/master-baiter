const JUNK =
  "script,style,noscript,svg,iframe,nav,footer,aside,form,header,dialog,[role=dialog],[aria-modal=true],[class*=cookie i],[id*=cookie i],[class*=consent i],[id*=consent i],[class*=banner i],[class*=advert i],[class*=-ad-i],[id*=sidebar i],[class*=newsletter i],[class*=subscribe i]"

export function extractPage(html: string): { title: string; text: string } {
  const doc = new DOMParser().parseFromString(html, "text/html")
  const meta = (p: string) =>
    doc.querySelector(`meta[property="${p}"],meta[name="${p}"]`)?.getAttribute("content")?.trim() ?? ""

  const title = meta("og:title") || doc.querySelector("h1")?.textContent?.trim() || doc.title?.trim() || ""
  const description = meta("og:description") || meta("description")

  const root = doc.querySelector("article") ?? doc.querySelector("main") ?? doc.body
  root?.querySelectorAll(JUNK).forEach((el) => el.remove())

  const blocks = Array.from(root?.querySelectorAll("h1,h2,h3,p,li,blockquote,td") ?? [])
    .map((el) => el.textContent?.replace(/\s+/g, " ").trim() ?? "")
    .filter((t) => t.length > 25)

  const body = blocks.length ? blocks.join("\n") : (root?.textContent?.replace(/\s+/g, " ").trim() ?? "")
  const text = [description, body].filter(Boolean).join("\n").slice(0, 14000)
  return { title, text }
}
