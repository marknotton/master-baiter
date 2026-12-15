import { SEARCH_PROMPT, SYSTEM_PROMPT } from "./prompt"
import type { AppSettings } from "./types"

async function post(settings: AppSettings, path: string, body: unknown) {
  if (!settings.apiKey) throw new Error("Add your OpenAI API key in settings")
  const res = await fetch(`https://api.openai.com/v1/${path}`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${settings.apiKey}` },
    body: JSON.stringify(body),
  })
  const json = await res.json().catch(() => ({}))
  if (!res.ok) throw new Error(json?.error?.message ?? `OpenAI error ${res.status}`)
  return json
}

export async function askWithContent(settings: AppSettings, page: { url: string; title: string; text: string }) {
  const json = await post(settings, "chat/completions", {
    model: settings.model,
    messages: [
      { role: "system", content: SYSTEM_PROMPT },
      { role: "user", content: `URL: ${page.url}\nTitle: ${page.title}\n\nContent:\n${page.text}` },
    ],
  })
  return String(json.choices?.[0]?.message?.content ?? "").trim()
}

/** Fallback when the page can't be fetched or is JS-only: let OpenAI browse it */
export async function askWithSearch(settings: AppSettings, url: string) {
  const json = await post(settings, "responses", {
    model: settings.model,
    instructions: SEARCH_PROMPT,
    tools: [{ type: "web_search" }],
    input: url,
  })
  if (typeof json.output_text === "string") return json.output_text.trim()
  const parts: string[] = []
  for (const item of json.output ?? []) {
    for (const c of item.content ?? []) if (c.type === "output_text") parts.push(c.text)
  }
  return parts.join("").trim()
}
