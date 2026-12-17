import { openExternal } from "../lib/platform"

// ── Tiny, safe markdown: [text](link), **bold**, bare links and paragraphs ────
// Built as React nodes (never innerHTML) and only http(s) links are made clickable.
const TOKEN = /\[([^\]]+)\]\((https?:\/\/[^)\s]+)\)|\*\*([^*]+)\*\*|(https?:\/\/[^\s)]+)/g

const decode = (s: string) => s.replace(/&amp;/g, "&")

export function Inline({ text }: { text: string }) {
  const out: React.ReactNode[] = []
  let last = 0
  const t = decode(text)
  for (const m of t.matchAll(TOKEN)) {
    if (m.index > last) out.push(t.slice(last, m.index))
    const url = m[2] ?? m[4]
    if (url) {
      out.push(
        <a
          key={m.index}
          href={url}
          onClick={(e) => {
            e.preventDefault()
            openExternal(url)
          }}
        >
          {m[1] ?? url}
        </a>,
      )
    } else out.push(<strong key={m.index}>{m[3]}</strong>)
    last = m.index + m[0].length
  }
  if (last < t.length) out.push(t.slice(last))
  return <>{out}</>
}

export function Prose({ text }: { text: string }) {
  return (
    <>
      {text
        .split(/\n{2,}/)
        .filter((p) => p.trim())
        .map((p, i) => (
          <p key={i}>
            <Inline text={p.trim()} />
          </p>
        ))}
    </>
  )
}

// ── One short headline sentence, then the rest as normal prose ────
// Hard cap so a rambling first sentence can't take over the card. The cut avoids splitting a markdown link.
export function splitAnswer(raw: string, cap = 140): { head: string; rest: string } {
  const t = decode(raw).trim()
  const first = t.match(/^(.+?[.!?])(?=\s|$)/s)?.[1] ?? t
  if (first.length <= cap) return { head: first, rest: t.slice(first.length).trim() }

  const inLink = (pos: number) => t.lastIndexOf("[", pos) > t.lastIndexOf(")", pos)
  let pos = -1
  for (const re of [/[,;:—–]\s/g, /\s/g]) {
    for (const m of t.slice(0, cap).matchAll(re)) if (m.index >= 60 && !inLink(m.index)) pos = m.index + (m[0].length > 1 ? 1 : 0)
    if (pos > 0) break
  }
  if (pos <= 0) return { head: first, rest: "" }
  return { head: `${t.slice(0, pos).trimEnd()}…`, rest: `…${t.slice(pos).trim()}` }
}

// ── List answers: a lead-in, then "• item" lines (see SYSTEM_PROMPT). Null when the answer is not a list. ────
export function splitList(raw: string): { lead: string; items: string[] } | null {
  const lines = decode(raw).split("\n")
  const items = lines.filter((l) => /^•\s/.test(l)).map((l) => l.replace(/^•\s+/, "").trim())
  if (items.length < 2) return null
  return { lead: lines.filter((l) => !/^•\s/.test(l)).join(" ").trim(), items }
}
