import { useState } from "react"
import { LinkIcon } from "../icons"
import { debugReport, type Entry } from "../lib/history"
import { openExternal, runtimeLabel } from "../lib/platform"
import { Menu } from "./Menu"

const hostOf = (u: string) => {
  try {
    return new URL(u).hostname.replace(/^www\./, "")
  } catch {
    return u
  }
}

type Props = {
  entry: Entry
  model: string
  /** The newest card is shown big at the top, the rest are compact */
  hero?: boolean
  onDelete: () => void
  onRetry: () => void
  /** Fetches a paragraph or two of extra detail (only when asked) */
  onExpand: () => Promise<void>
}

export function AnswerCard({ entry, model, hero, onDelete, onRetry, onExpand }: Props) {
  const [copied, setCopied] = useState("")
  const [open, setOpen] = useState(false)
  const [loading, setLoading] = useState(false)
  const [moreError, setMoreError] = useState("")

  const toggleMore = async () => {
    if (open) return setOpen(false)
    setMoreError("")
    if (!entry.detail) {
      setLoading(true)
      try {
        await onExpand()
      } catch (e) {
        setMoreError(e instanceof Error ? e.message : "Couldn't get more detail. Try again.")
        setLoading(false)
        return
      }
      setLoading(false)
    }
    setOpen(true)
  }
  const link = entry.original.match(/https?:\/\/\S+/)?.[0] ?? entry.original
  const target = entry.source ?? link
  const differs = !!entry.source && entry.source !== link

  const copy = async (what: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text)
      setCopied(what)
      setTimeout(() => setCopied(""), 1400)
    } catch {
      // Clipboard can be blocked; the text stays selectable so nothing is lost
    }
  }

  const report = () => debugReport(entry, { version: __APP_VERSION__, runtime: runtimeLabel, model })

  return (
    <article className={`answer answer--${entry.status}${hero ? " answer--hero" : ""}`}>
      <div className="answer__main">
        {entry.status === "done" && (
          <>
            <p className="answer__text">{entry.answer}</p>
            {open && entry.detail && (
              <div className="answer__detail">
                {entry.detail.split(/\n{2,}/).map((para, i) => (
                  <p key={i}>{para}</p>
                ))}
              </div>
            )}
            {moreError && <p className="answer__problem">{moreError}</p>}
            <button className="link-btn" onClick={toggleMore} disabled={loading}>
              {loading ? "Loading…" : open ? "Show less" : "Show more"}
            </button>
            <p className="answer__heading">{entry.title}</p>
          </>
        )}
        {entry.status === "pending" && (
          <>
            <p className="answer__status pulse" aria-live="polite">
              {entry.step ?? "Working…"}
            </p>
            <p className="answer__heading">{hostOf(target)}</p>
          </>
        )}
        {entry.status === "error" && (
          <>
            <p className="answer__problem">{entry.error}</p>
            <p className="answer__heading">{hostOf(target)}</p>
          </>
        )}
      </div>

      {/* Every card can always jump to the link, whatever state it's in */}
      <div className="answer__actions">
        <button className="btn btn--sm btn--secondary" onClick={() => openExternal(target)}>
          <LinkIcon /> {differs ? `Open ${hostOf(target)}` : "Open link"}
        </button>
        {differs && (
          <button className="btn btn--sm btn--secondary" onClick={() => openExternal(link)}>
            Original link
          </button>
        )}
        {entry.status === "error" && (
          <button className="btn btn--sm btn--secondary" onClick={onRetry}>
            Try again
          </button>
        )}
        <span className="grow" />
        <Menu
          label="Card options"
          items={[
            { label: "Try again", onSelect: onRetry, hidden: entry.status === "pending" },
            {
              label: copied === "answer" ? "Copied" : "Copy answer",
              onSelect: () => copy("answer", entry.answer ?? ""),
              hidden: entry.status !== "done",
            },
            { label: "Copy debug info", onSelect: () => copy("debug", report()), hidden: !entry.log?.length },
            { divider: true },
            { label: "Delete", onSelect: onDelete, danger: true },
          ]}
        />
      </div>

      {entry.log && entry.log.length > 0 && entry.status !== "done" && (
        <details className="details" open={entry.status === "error" && hero}>
          <summary>Details</summary>
          <pre>{report()}</pre>
          <button className="btn btn--sm btn--secondary" onClick={() => copy("debug", report())}>
            {copied === "debug" ? "Copied" : "Copy debug info"}
          </button>
        </details>
      )}
    </article>
  )
}
