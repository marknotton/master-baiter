import { useEffect, useState, type CSSProperties } from "react"
import { LinkIcon } from "../icons"
import { aiPrompt, debugReport, type Entry } from "../lib/history"
import { openExternal, runtimeLabel } from "../lib/platform"
import { Favicon } from "./Favicon"
import { siteColour } from "../lib/siteColour"
import { parseUrls } from "../lib/urls"
import { Menu } from "./Menu"
import { Inline, Prose, splitAnswer, splitList } from "./Prose"

const hostOf = (u: string) => {
  try {
    return new URL(u).hostname.replace(/^www\./, "")
  } catch {
    return u
  }
}

// "10:58" today, "15 Dec, 10:58" this year, "15 Dec 2025" before that
function stamp(t: number): string {
  const d = new Date(t)
  const now = new Date()
  const time = d.toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" })
  if (d.toDateString() === now.toDateString()) return time
  const day = d.toLocaleDateString("en-GB", {
    day: "numeric",
    month: "short",
    ...(d.getFullYear() === now.getFullYear() ? {} : { year: "numeric" }),
  })
  return d.getFullYear() === now.getFullYear() ? `${day}, ${time}` : day
}

type Props = {
  entry: Entry
  model: string
  /** Show the preview picture across the top (Settings) */
  thumbnails?: boolean
  /** The newest card is shown big at the top, the rest are compact */
  hero?: boolean
  onDelete: () => void
  onRetry: () => void
  /** Fetches a paragraph or two of extra detail (only when asked) */
  onExpand: () => Promise<void>
  /** Reddit only: fetch and summarise the top comments (on request, so tokens are only spent when wanted) */
  onComments: () => Promise<void>
}

export function AnswerCard({ entry, model, thumbnails, hero, onDelete, onRetry, onExpand, onComments }: Props) {
  const [loadingComments, setLoadingComments] = useState(false)
  const [commentsError, setCommentsError] = useState("")
  const loadComments = async () => {
    setCommentsError("")
    setLoadingComments(true)
    try {
      await onComments()
    } catch (e) {
      setCommentsError(e instanceof Error ? e.message : "Couldn't get the comments. Try again.")
    }
    setLoadingComments(false)
  }
  const [copied, setCopied] = useState("")
  const [thumbFailed, setThumbFailed] = useState(false)
  const [stripe, setStripe] = useState<string | null>(null)
  const [open, setOpen] = useState(false)
  const [debug, setDebug] = useState(false)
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
  // The stripe of a finished card takes the colour of the site's icon (red and orange stay for failed and working)
  const siteHost = hostOf(entry.source ?? entry.original.match(/https?:\/\/\S+/)?.[0] ?? entry.original)
  useEffect(() => {
    if (entry.status !== "done" || !siteHost) return
    let gone = false
    siteColour(siteHost, [entry.icon, `https://www.google.com/s2/favicons?domain=${encodeURIComponent(siteHost)}&sz=64`]).then(
      (c) => !gone && setStripe(c),
    )
    return () => {
      gone = true
    }
  }, [entry.status, siteHost, entry.icon])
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
    <article
      className={`answer answer--${entry.status}${hero ? " answer--hero" : ""}`}
      style={entry.status === "done" && stripe ? ({ "--status": stripe } as CSSProperties) : undefined}
    >
      {thumbnails && entry.status === "done" && entry.image && !thumbFailed && (
        // Hotlink-protected or broken pictures just vanish, and no picture reserves no space
        <img
          className="answer__thumb"
          src={entry.image}
          alt=""
          loading="lazy"
          referrerPolicy="no-referrer"
          onError={() => setThumbFailed(true)}
        />
      )}
      <div className="answer__main">
        {entry.status === "done" && (
          <>
            {(() => {
              const list = splitList(entry.answer ?? "")
              if (list)
                return (
                  <>
                    {list.lead && (
                      <p className="answer__text">
                        <Inline text={list.lead} />
                      </p>
                    )}
                    <ol className="answer__list">
                      {list.items.map((item, i) => (
                        <li key={i}>
                          <Inline text={item} />
                        </li>
                      ))}
                    </ol>
                  </>
                )
              const { head, rest } = splitAnswer(entry.answer ?? "")
              return (
                <>
                  <p className="answer__text">
                    <Inline text={head} />
                  </p>
                  {rest && (
                    <div className="answer__prose">
                      <Prose text={rest} />
                    </div>
                  )}
                </>
              )
            })()}
            {open && entry.detail && (
              <div className="answer__detail">
                <Prose text={entry.detail} />
              </div>
            )}
            {moreError && <p className="answer__problem">{moreError}</p>}
            {entry.comments && (
              <div className="answer__comments">
                <p className="answer__label">What Reddit thinks</p>
                <Prose text={entry.comments} />
              </div>
            )}
            {commentsError && <p className="answer__problem">{commentsError}</p>}
            <button className="link-btn" onClick={toggleMore} disabled={loading}>
              {loading ? "Loading…" : open ? "Show less" : "Show more"}
            </button>
            {entry.reddit && !entry.comments && (
              <button className="link-btn" onClick={loadComments} disabled={loadingComments}>
                {loadingComments ? "Reading the comments…" : "Summarise the Reddit comments"}
              </button>
            )}
            <p className="answer__heading">
              <Favicon host={hostOf(target)} icon={entry.icon} /> <span>{entry.title}</span>
            </p>
          </>
        )}
        {entry.status === "pending" && (
          <>
            <p className="answer__status pulse" aria-live="polite">
              {entry.step ?? "Working…"}
            </p>
            <p className="answer__heading">
              <Favicon host={hostOf(target)} icon={entry.icon} /> <span>{hostOf(target)}</span>
            </p>
          </>
        )}
        {entry.status === "error" && (
          <>
            <p className="answer__problem">{entry.error}</p>
            <p className="answer__heading">
              <Favicon host={hostOf(target)} icon={entry.icon} /> <span>{hostOf(target)}</span>
            </p>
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
        <time
          className="answer__time"
          dateTime={new Date(entry.createdAt).toISOString()}
          title={new Date(entry.createdAt).toLocaleString("en-GB")}
        >
          {stamp(entry.createdAt)}
        </time>
        <Menu
          label="Card options"
          items={[
            { label: "Try again", onSelect: onRetry, hidden: entry.status === "pending" },
            { label: "Summarise comments again", onSelect: loadComments, hidden: !entry.comments },
            {
              label: copied === "answer" ? "Copied" : "Copy answer",
              onSelect: () => copy("answer", entry.answer ?? ""),
              hidden: entry.status !== "done",
            },
            {
              label: copied === "prompt" ? "Copied" : "Copy AI prompt",
              onSelect: () => copy("prompt", aiPrompt(entry)),
              hidden: entry.status !== "done",
            },
            // The link as it was shared (a Reddit or Google share link stays as it was), not the page it led to
            { label: copied === "link" ? "Copied" : "Copy original link", onSelect: () => copy("link", parseUrls(entry.original)[0] ?? entry.original) },
            { label: debug ? "Hide debug info" : "Show debug info", onSelect: () => setDebug((v) => !v), hidden: !entry.log?.length },
            { label: "Copy debug info", onSelect: () => copy("debug", report()), hidden: !entry.log?.length },
            { divider: true },
            { label: "Delete", onSelect: onDelete, danger: true },
          ]}
        />
      </div>

      {entry.log && entry.log.length > 0 && (debug || entry.status !== "done") && (
        <details key={String(debug)} className="details" open={debug || (entry.status === "error" && hero)}>
          <summary>Debug info</summary>
          <pre>{report()}</pre>
          <button className="btn btn--sm btn--secondary" onClick={() => copy("debug", report())}>
            {copied === "debug" ? "Copied" : "Copy debug info"}
          </button>
        </details>
      )}
    </article>
  )
}
