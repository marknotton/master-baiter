import { useState } from "react"
import { CloseIcon, CopyIcon } from "../icons"
import type { Entry } from "../lib/history"
import { openExternal } from "../lib/platform"

const hostOf = (u: string) => {
  try {
    return new URL(u).hostname.replace(/^www\./, "")
  } catch {
    return u
  }
}

type Props = { entry: Entry; onDelete: () => void; onRetry: () => void }

export function AnswerCard({ entry, onDelete, onRetry }: Props) {
  const [copied, setCopied] = useState(false)
  const link = entry.original.match(/https?:\/\/\S+/)?.[0] ?? entry.original
  const differs = !!entry.source && entry.source !== link

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(entry.answer ?? "")
      setCopied(true)
      setTimeout(() => setCopied(false), 1200)
    } catch {
      // Clipboard can be blocked; the text stays selectable so nothing is lost
    }
  }

  return (
    <article className={`answer${entry.status === "error" ? " answer--error" : ""}`}>
      <button className="btn btn--icon answer__delete" onClick={onDelete} aria-label="Delete this card">
        <CloseIcon />
      </button>

      {entry.status === "pending" && (
        <>
          <p className="text-2 pulse">{entry.step ?? "Working…"}</p>
          <p className="text-3 answer__host">{hostOf(link)}</p>
        </>
      )}

      {entry.status === "error" && (
        <>
          <p className="answer__problem">{entry.error}</p>
          <p className="text-3 answer__host">{hostOf(link)}</p>
          <div className="answer__actions">
            <button className="btn btn--sm btn--secondary" onClick={onRetry}>
              Try again
            </button>
            <button className="btn btn--sm btn--secondary" onClick={() => openExternal(link)}>
              Open link
            </button>
          </div>
        </>
      )}

      {entry.status === "done" && (
        <>
          <p className="answer__text">{entry.answer}</p>
          <p className="answer__heading">{entry.title}</p>
          <div className="answer__actions">
            <button className="btn btn--sm btn--secondary" onClick={() => openExternal(entry.source ?? link)}>
              {differs ? `Open ${hostOf(entry.source!)}` : "Open site"}
            </button>
            {differs && (
              <button className="btn btn--sm btn--secondary" onClick={() => openExternal(link)}>
                Original link
              </button>
            )}
            <button className="btn btn--sm btn--secondary" onClick={copy}>
              <CopyIcon /> {copied ? "Copied" : "Copy"}
            </button>
          </div>
        </>
      )}
    </article>
  )
}
