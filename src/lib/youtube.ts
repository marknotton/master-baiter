import type { Page } from "./fetchPage"
import { get } from "./fetchPage"
import { clip } from "./extract"
import type { Fetcher } from "./types"

// ── YouTube: every link form to one video ID ────
const ID = /^[\w-]{11}$/

export function youtubeId(raw: string): string | null {
  try {
    const u = new URL(raw)
    const h = u.hostname.replace(/^(www|m|music)\./, "")
    const ok = (v?: string | null) => (v && ID.test(v) ? v : null)
    if (h === "youtu.be") return ok(u.pathname.split("/")[1])
    if (h === "youtube.com" || h === "youtube-nocookie.com") {
      if (u.pathname === "/watch") return ok(u.searchParams.get("v"))
      return ok(u.pathname.match(/^\/(?:shorts|embed|live|v|e)\/([\w-]{11})/)?.[1])
    }
  } catch {
    // Not a URL
  }
  return null
}

// The player data is a big JSON blob assigned to a variable in the page. Find where it ends by counting braces.
export function playerResponse(html: string): Record<string, any> | null {
  const marker = "ytInitialPlayerResponse"
  const at = html.indexOf(marker)
  if (at < 0) return null
  const start = html.indexOf("{", at)
  if (start < 0) return null
  let depth = 0
  let inStr = false
  for (let i = start; i < html.length; i++) {
    const c = html[i]
    if (inStr) {
      if (c === "\\") i++
      else if (c === '"') inStr = false
    } else if (c === '"') inStr = true
    else if (c === "{") depth++
    else if (c === "}" && --depth === 0) {
      try {
        return JSON.parse(html.slice(start, i + 1))
      } catch {
        return null
      }
    }
  }
  return null
}

// "0:00 Intro" style lines in the description become a chapter list
export function chaptersFrom(description: string): string {
  return description
    .split("\n")
    .map((l) => l.trim().match(/^\(?((?:\d{1,2}:)?\d{1,2}:\d{2})\)?\s*[-–—:]?\s*(.{3,80})$/))
    .filter(Boolean)
    .map((m) => `${m![1]} ${m![2]}`)
    .slice(0, 30)
    .join("\n")
}

// Long transcripts: take the start, middle and end so a summary covers the whole video, not just the intro
export function sampleTranscript(text: string, budget: number): string {
  if (text.length <= budget) return text
  const part = Math.floor(budget / 3)
  const mid = Math.floor(text.length / 2 - part / 2)
  return `${text.slice(0, part)} […] ${text.slice(mid, mid + part)} […] ${text.slice(-part)}`
}

type Track = { baseUrl: string; languageCode?: string; kind?: string }

function pickTrack(tracks: Track[]): Track | undefined {
  const en = tracks.filter((t) => t.languageCode?.startsWith("en"))
  return en.find((t) => t.kind !== "asr") ?? en[0] ?? tracks[0]
}

export const VIDEO_BUDGET = 6500

export async function fetchYouTube(
  id: string,
  fetcher: Fetcher,
  log: (l: string) => void,
  opts: { tabTranscript?: (id: string) => Promise<string | null> } = {},
): Promise<Page | null> {
  const watch = await get(fetcher, `https://www.youtube.com/watch?v=${id}&hl=en`, log)
  const pr = watch ? playerResponse(watch.text) : null
  const d = pr?.videoDetails

  if (!d) {
    // Consent wall or a block: the oEmbed endpoint still gives title and channel
    log("No player data on the page, trying oEmbed")
    const o = await get(
      fetcher,
      `https://www.youtube.com/oembed?url=${encodeURIComponent(`https://www.youtube.com/watch?v=${id}`)}&format=json`,
      log,
    )
    try {
      const j = o ? JSON.parse(o.text) : null
      if (j?.title) return { title: j.title, text: `${j.title}\nChannel: ${j.author_name ?? "unknown"}`, via: "youtube", video: true }
    } catch {
      // fall through
    }
    return null
  }

  const description: string = d.shortDescription ?? ""
  const chapters = chaptersFrom(description)
  const mins = Math.round(Number(d.lengthSeconds ?? 0) / 60)
  log(
    `Video: "${d.title}" by ${d.author}, ${mins} min, description ${description.length.toLocaleString()} chars${chapters ? ", has chapters" : ""}`,
  )

  // Captions: YouTube now wants a proof-of-origin token for these, so this often comes back empty. We try, then fall back.
  let transcript = ""
  const tracks: Track[] = pr?.captions?.playerCaptionsTracklistRenderer?.captionTracks ?? []
  const track = pickTrack(tracks)
  if (track) {
    const cap = await get(fetcher, `${track.baseUrl}&fmt=json3`, log)
    try {
      const events: { segs?: { utf8: string }[] }[] = cap?.text ? (JSON.parse(cap.text).events ?? []) : []
      transcript = events
        .flatMap((e) => e.segs?.map((s) => s.utf8) ?? [])
        .join("")
        .replace(/\s+/g, " ")
        .trim()
    } catch {
      transcript = ""
    }
    log(
      transcript
        ? `Captions: ${transcript.length.toLocaleString()} chars (${track.languageCode}${track.kind === "asr" ? ", auto-generated" : ""})`
        : "Captions came back empty (YouTube may require a proof-of-origin token)",
    )
  } else log("This video has no caption tracks")

  if (!transcript && opts.tabTranscript) {
    log("Trying the transcript panel of the open YouTube tab")
    transcript = ((await opts.tabTranscript(id)) ?? "").replace(/\s+/g, " ").trim()
    log(transcript ? `Transcript panel: ${transcript.length.toLocaleString()} chars` : "No transcript from the open tab")
  }

  const parts = [
    `Channel: ${d.author}${mins ? `, ${mins} min` : ""}`,
    chapters ? `Chapters:\n${chapters}` : "",
    !transcript || description.length < 600 ? `Description: ${clip(description, 1200)}` : "",
    transcript ? `Transcript: ${sampleTranscript(transcript, VIDEO_BUDGET - 1500)}` : "",
  ].filter(Boolean)
  return { title: d.title, text: parts.join("\n"), via: "youtube", video: true }
}
