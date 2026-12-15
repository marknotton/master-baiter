import { useState } from "react"
import { CopyIcon } from "../icons"
import type { Result } from "../lib/types"

export function AnswerCard({ result }: { result: Result }) {
  const [copied, setCopied] = useState(false)

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(`${result.heading}\n${result.answer}`)
      setCopied(true)
      setTimeout(() => setCopied(false), 1200)
    } catch {
      // Clipboard can be blocked; the text stays selectable so nothing is lost
    }
  }

  let host = result.sourceUrl
  try {
    host = new URL(result.sourceUrl).hostname.replace(/^www\./, "")
  } catch {
    // Keep the raw link if it isn't a valid URL
  }

  return (
    <article className="answer">
      {result.heading && <h2 className="answer__heading">{result.heading}</h2>}
      <p className="answer__text">{result.answer}</p>
      <div className="answer__foot">
        <a className="text-3" href={result.sourceUrl} target="_blank" rel="noreferrer">
          {host}
        </a>
        <button className="btn btn--sm btn--secondary" onClick={copy}>
          <CopyIcon /> {copied ? "Copied" : "Copy"}
        </button>
      </div>
    </article>
  )
}
