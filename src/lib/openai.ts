import { clip } from "./extract"
import { DETAIL_PROMPT, SEARCH_PROMPT, SYSTEM_PROMPT } from "./prompt"
import type { AppSettings } from "./types"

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

export type Item = { title: string; text: string }

// ── One request for many articles ────
// The instructions are sent once instead of once per link, and only title + trimmed body go over the wire.
export async function askBatch(
  settings: AppSettings,
  items: Item[],
  maxChars: number,
  log: (l: string) => void = () => {},
): Promise<string[]> {
  const user = items.map((it, i) => `#${i + 1} ${it.title}\n${clip(it.text, maxChars)}`).join("\n\n")
  log(
    `Asking ${settings.model} about ${items.length} link${items.length === 1 ? "" : "s"} (${user.length.toLocaleString()} chars sent, up to ${maxChars.toLocaleString()} per link)`,
  )
  const json = await post(settings, "chat/completions", {
    model: settings.model,
    max_completion_tokens: 100 + items.length * 120,
    messages: [
      { role: "system", content: SYSTEM_PROMPT },
      { role: "user", content: user },
    ],
  })
  const reply = String(json.choices?.[0]?.message?.content ?? "")
  const u = json.usage
  log(
    `OpenAI replied${u ? ` (${u.prompt_tokens} tokens in, ${u.completion_tokens} out)` : ""}: ${reply.replace(/\n/g, " | ").slice(0, 200)}`,
  )
  return parseLines(reply, items.length)
}

export function parseLines(raw: string, count: number): string[] {
  const out: string[] = Array(count).fill("")
  let current = -1
  for (const line of raw.split("\n")) {
    const m = line.match(/^\s*#?(\d+)\s*[:.)-]\s*(.*)$/)
    if (m && +m[1] >= 1 && +m[1] <= count) {
      current = +m[1] - 1
      out[current] = m[2].trim()
    } else if (current >= 0 && line.trim()) {
      out[current] += ` ${line.trim()}`
    }
  }
  // A single item with a bare reply (no "1:") is still an answer
  if (count === 1 && !out[0] && raw.trim()) out[0] = raw.trim()
  return out
}

// ── Last resort: let OpenAI browse the page itself (costs more, so only when everything else failed) ────
export async function askWithSearch(settings: AppSettings, url: string, log: (l: string) => void = () => {}): Promise<string> {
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
  if (typeof json.output_text === "string") return json.output_text.trim()
  const parts: string[] = []
  for (const item of json.output ?? []) for (const c of item.content ?? []) if (c.type === "output_text") parts.push(c.text)
  return parts.join("").trim()
}

// ── On demand: a paragraph or two of extra detail for one card ────
export async function askDetail(settings: AppSettings, item: Item, log: (l: string) => void = () => {}): Promise<string> {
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
  log(`OpenAI replied${u ? ` (${u.prompt_tokens} tokens in, ${u.completion_tokens} out)` : ""}`)
  return String(json.choices?.[0]?.message?.content ?? "").trim()
}
