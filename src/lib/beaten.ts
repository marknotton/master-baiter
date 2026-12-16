import { normaliseUrl } from "./urls"
import { youtubeId } from "./youtube"

// ── "Have I beaten this already?" ────
// One key per page: YouTube links in any shape share the video id, everything else uses the usual tidy-up.
// extension/content.ts keeps a copy of this rule (it can't import), so change both together.
export const beatenKey = (raw: string): string => {
  const id = youtubeId(raw)
  return id ? `yt:${id}` : normaliseUrl(raw)
}

type Seen = { original: string; source?: string; reddit?: string; status: string }

/** Every key the finished cards answer to, mirrored to extension storage so page hooks can show what's been beaten */
export function beatenKeys(entries: Seen[]): string[] {
  const keys = new Set<string>()
  for (const e of entries) {
    if (e.status !== "done") continue
    const first = e.original.match(/https?:\/\/\S+/)?.[0]
    for (const u of [first, e.source, e.reddit]) if (u) keys.add(beatenKey(u))
  }
  return [...keys]
}
