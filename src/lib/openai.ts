import { clip } from "./extract"
import { CONSENSUS_PROMPT, DETAIL_PROMPT, SEARCH_PROMPT, SYSTEM_PROMPT } from "./prompt"
import type { Comment } from "./reddit"
import type { AppSettings } from "./types"

export type OnUsage = (u: { input: number; output: number }) => void
const noop = () => {}

async function post(settings: AppSettings, path: string, body: unknown, ms = 30000) {
  if (!settings.apiKey) throw new Error("Add your OpenAI API key in settings, then try again.")
  // Abort the request itself, not just stop waiting for it
  const ctl = new AbortController()
  const timer = setTimeout(() => ctl.abort(), ms)
  let res: Response
  try {
    res = await fetch(`https://api.openai.com/v1/${path}`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${settings.apiKey}` },
      body: JSON.stringify(body),
      signal: ctl.signal,
    })
  } catch (e) {
    if (ctl.signal.aborted) throw new Error(`OpenAI didn't answer within ${Math.round(ms / 1000)}s. Check your connection and try again.`)
    throw new Error(`Couldn't reach OpenAI (${e instanceof Error ? e.message : "network error"}). Check your connection.`)
  } finally {
    clearTimeout(timer)
  }
  const json = await res.json().catch(() => ({}))
  if (!res.ok) throw new Error(json?.error?.message ?? `OpenAI said no (${res.status}). Check your key and try again.`)
  return json
}

export type Item = { title: string; text: string; video?: boolean; max?: number }

// ── One request for many articles ────
// The instructions are sent once instead of once per link, and only title + trimmed body go over the wire.
export async function askBatch(
  settings: AppSettings,
  items: Item[],
  maxChars: number,
  log: (l: string) => void = noop,
  onUsage: OnUsage = noop,
): Promise<string[]> {
  const user = items.map((it, i) => `#${i + 1}${it.video ? " [video]" : ""} ${it.title}\n${clip(it.text, it.max ?? maxChars)}`).join("\n\n")
  log(
    `Asking ${settings.model} about ${items.length} link${items.length === 1 ? "" : "s"} (${user.length.toLocaleString()} chars sent, up to ${maxChars.toLocaleString()} per link)`,
  )
  const json = await post(settings, "chat/completions", {
    model: settings.model,
    max_completion_tokens: 100 + items.length * 260, // room for a list answer; plain answers stay short on their own
    messages: [
      { role: "system", content: SYSTEM_PROMPT },
      { role: "user", content: user },
    ],
  })
  const reply = String(json.choices?.[0]?.message?.content ?? "")
  const u = json.usage
  if (u) onUsage({ input: u.prompt_tokens ?? 0, output: u.completion_tokens ?? 0 })
  log(
    `OpenAI replied${u ? ` (${u.prompt_tokens} tokens in, ${u.completion_tokens} out)` : ""}: ${reply.replace(/\n/g, " | ").slice(0, 200)}`,
  )
  return parseLines(reply, items.length)
}

export function parseLines(raw: string, count: number): string[] {
  const out: string[] = Array(count).fill("")
  // Items the model numbered itself ("1: …", "2: …") instead of using "• ": the first one landed in the answer's own slot
  const numbered: boolean[] = Array(count).fill(false)
  let current = -1
  for (const line of raw.split("\n")) {
    const m = line.match(/^\s*#?(\d+)\s*[:.)-]\s*(.*)$/)
    if (m && +m[1] >= 1 && +m[1] <= count) {
      current = +m[1] - 1
      out[current] = m[2].trim()
    } else if (m && current >= 0 && +m[1] > count) {
      // A number past the last link is a list item of the current answer: keep it on its own line
      numbered[current] = true
      out[current] += `\n• ${m[2].trim()}`
    } else if (current >= 0 && line.trim()) {
      // List answers: "• item" lines stay on their own lines, anything else is a wrapped line of the previous text
      const bullet = line.match(/^\s*[•*-]\s+(.*)$/)
      out[current] += bullet ? `\n• ${bullet[1].trim()}` : ` ${line.trim()}`
    }
  }
  for (let i = 0; i < out.length; i++) {
    out[i] = out[i].trim()
    // "1: first" followed by "2: second"…: the first line is item 1, not a headline, so it joins the list
    if (numbered[i] && out[i] && !out[i].startsWith("•")) out[i] = `• ${out[i]}`
  }
  // A single item with a bare reply (no "1:") is still an answer
  if (count === 1 && !out[0] && raw.trim()) out[0] = raw.trim()
  return out
}

// ── Last resort: let OpenAI browse the page itself (costs more, so only when everything else failed) ────
// Returns null when the AI couldn't open the page. It tends to answer "I'm unable to access…" and then make something up,
// and a made-up answer is worse than an honest failure.
const REFUSAL =
  /unable to (access|open|browse|retrieve|read)|can(?:'|’)?t (access|open|browse|read)|cannot (access|open|browse|read)|could(?:n'|n’)?t (access|open|read)|not able to (access|open|read)|don(?:'|’)?t have access|website restrictions|UNREADABLE/i

// Tracking junk the AI's search tool adds to links, and its bracketed citations, which only add noise
export function cleanSearchReply(raw: string): string | null {
  const text = raw
    .replace(/\s*\(\[[^\]]*\]\([^)]*\)\)/g, "")
    .replace(/([?&])utm_source=openai(&amp;|&)?/g, (_m, sep, tail) => (tail ? sep : ""))
    .trim()
  return !text || REFUSAL.test(text) ? null : text
}

export async function askWithSearch(
  settings: AppSettings,
  url: string,
  log: (l: string) => void = noop,
  onUsage: OnUsage = noop,
): Promise<string | null> {
  log("Asking OpenAI to search the page itself (this costs more tokens)")
  const json = await post(
    settings,
    "responses",
    {
      model: settings.model,
      instructions: SEARCH_PROMPT,
      tools: [{ type: "web_search" }],
      input: url,
    },
    60000,
  )
  const u = json.usage
  if (u) onUsage({ input: u.input_tokens ?? 0, output: u.output_tokens ?? 0 })
  let raw = typeof json.output_text === "string" ? json.output_text : ""
  if (!raw) {
    const parts: string[] = []
    for (const item of json.output ?? []) for (const c of item.content ?? []) if (c.type === "output_text") parts.push(c.text)
    raw = parts.join("")
  }
  const clean = cleanSearchReply(raw)
  log(
    clean
      ? `Search answer: ${clean.slice(0, 160)}`
      : `The AI couldn't open the page either: ${raw.trim().slice(0, 160) || "(empty reply)"}`,
  )
  return clean
}

// ── On demand: a paragraph or two of extra detail for one card ────
export async function askDetail(
  settings: AppSettings,
  item: Item,
  log: (l: string) => void = noop,
  onUsage: OnUsage = noop,
): Promise<string> {
  const user = `${item.title}\n${clip(item.text, 6000)}`
  log(`Asking ${settings.model} for more detail (${user.length.toLocaleString()} chars sent)`)
  const json = await post(settings, "chat/completions", {
    model: settings.model,
    max_completion_tokens: 450,
    messages: [
      { role: "system", content: DETAIL_PROMPT },
      { role: "user", content: user },
    ],
  })
  const u = json.usage
  if (u) onUsage({ input: u.prompt_tokens ?? 0, output: u.completion_tokens ?? 0 })
  log(`OpenAI replied${u ? ` (${u.prompt_tokens} tokens in, ${u.completion_tokens} out)` : ""}`)
  return String(json.choices?.[0]?.message?.content ?? "").trim()
}

// ── On demand: what the Reddit comments agree on ────
export async function askConsensus(
  settings: AppSettings,
  data: { title: string; comments: Comment[] },
  log: (l: string) => void = noop,
  onUsage: OnUsage = noop,
): Promise<string> {
  const user = `Post: ${data.title}\n\n${data.comments.map((c, i) => `${i + 1}. (${c.score}) ${c.text}`).join("\n")}`
  log(`Asking ${settings.model} to summarise ${data.comments.length} comments (${user.length.toLocaleString()} chars sent)`)
  const json = await post(settings, "chat/completions", {
    model: settings.model,
    max_completion_tokens: 220,
    messages: [
      { role: "system", content: CONSENSUS_PROMPT },
      { role: "user", content: user },
    ],
  })
  const u = json.usage
  if (u) onUsage({ input: u.prompt_tokens ?? 0, output: u.completion_tokens ?? 0 })
  log(`OpenAI replied${u ? ` (${u.prompt_tokens} tokens in, ${u.completion_tokens} out)` : ""}`)
  return String(json.choices?.[0]?.message?.content ?? "").trim()
}
