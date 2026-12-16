import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react"
import { createPortal } from "react-dom"
import { DotsIcon } from "../icons"

export type MenuItem =
  | { label: string; onSelect: () => void; danger?: boolean; checked?: boolean; hidden?: boolean }
  | { divider: true }
  | { heading: string }

// ── Small "…" popover menu ────
// Closes on outside click, Escape, or choosing something.
export function Menu({ items, label, icon }: { items: MenuItem[]; label: string; icon?: ReactNode }) {
  const [open, setOpen] = useState(false)
  const [pos, setPos] = useState<{ left: number; top: number; maxHeight: number } | null>(null)
  const btn = useRef<HTMLButtonElement>(null)
  const list = useRef<HTMLDivElement>(null)

  // The list lives in a fixed layer on <body>, so no card or popup edge can clip it. It is measured, then
  // kept fully inside the window: right-aligned to the button where there's room, shifted in where there isn't,
  // and opened upwards when there is more space above than below.
  useLayoutEffect(() => {
    if (!open || !btn.current || !list.current) return setPos(null)
    const pad = 8
    const b = btn.current.getBoundingClientRect()
    const w = list.current.offsetWidth
    const h = list.current.scrollHeight
    const vw = document.documentElement.clientWidth
    const vh = window.innerHeight
    const below = vh - b.bottom - pad
    const above = b.top - pad
    const up = below < h && above > below
    const maxHeight = Math.max(120, up ? above : below)
    const height = Math.min(h, maxHeight)
    setPos({
      left: Math.min(Math.max(pad, b.right - w), Math.max(pad, vw - w - pad)),
      top: up ? Math.max(pad, b.top - 4 - height) : b.bottom + 4,
      maxHeight,
    })
  }, [open])

  useEffect(() => {
    if (!open) return
    const away = (e: Event) => {
      const t = e.target as Node
      if (!btn.current?.contains(t) && !list.current?.contains(t)) setOpen(false)
    }
    const esc = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false)
    // A fixed list wouldn't follow the button, so close it if the page moves
    const close = () => setOpen(false)
    document.addEventListener("pointerdown", away)
    document.addEventListener("keydown", esc)
    window.addEventListener("resize", close)
    window.addEventListener("scroll", close, true)
    return () => {
      document.removeEventListener("pointerdown", away)
      document.removeEventListener("keydown", esc)
      window.removeEventListener("resize", close)
      window.removeEventListener("scroll", close, true)
    }
  }, [open])

  return (
    <div className="menu">
      <button
        ref={btn}
        className="btn btn--icon btn--ghost"
        aria-label={label}
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={() => setOpen((v) => !v)}
      >
        {icon ?? <DotsIcon />}
      </button>
      {open &&
        createPortal(
          <div
            className="menu__list"
            role="menu"
            ref={list}
            style={pos ? { left: pos.left, top: pos.top, maxHeight: pos.maxHeight } : { left: 0, top: 0, visibility: "hidden" }}
          >
            {items.map((it, i) =>
              "divider" in it ? (
                <hr key={i} />
              ) : "heading" in it ? (
                <p key={i} className="menu__heading">
                  {it.heading}
                </p>
              ) : it.hidden ? null : (
                <button
                  key={i}
                  role="menuitem"
                  className={`menu__item${it.danger ? " menu__item--danger" : ""}`}
                  onClick={() => {
                    setOpen(false)
                    it.onSelect()
                  }}
                >
                  <span className="menu__check">{it.checked ? "✓" : ""}</span>
                  {it.label}
                </button>
              ),
            )}
          </div>,
          document.body,
        )}
    </div>
  )
}
