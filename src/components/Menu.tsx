import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react"
import { DotsIcon } from "../icons"

export type MenuItem =
  | { label: string; onSelect: () => void; danger?: boolean; checked?: boolean; hidden?: boolean }
  | { divider: true }
  | { heading: string }

// ── Small "…" popover menu ────
// Closes on outside click, Escape, or choosing something.
export function Menu({ items, label, icon }: { items: MenuItem[]; label: string; icon?: ReactNode }) {
  const [open, setOpen] = useState(false)
  const [up, setUp] = useState(false)
  const ref = useRef<HTMLDivElement>(null)
  const list = useRef<HTMLDivElement>(null)

  // Open upwards when the list would run off the bottom (cards near the pinned input)
  useLayoutEffect(() => {
    if (!open || !ref.current || !list.current) return
    const room = window.innerHeight - 76 - ref.current.getBoundingClientRect().bottom
    setUp(room < list.current.offsetHeight + 8)
  }, [open])

  useEffect(() => {
    if (!open) return
    const away = (e: Event) => !ref.current?.contains(e.target as Node) && setOpen(false)
    const esc = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false)
    document.addEventListener("pointerdown", away)
    document.addEventListener("keydown", esc)
    return () => {
      document.removeEventListener("pointerdown", away)
      document.removeEventListener("keydown", esc)
    }
  }, [open])

  return (
    <div className="menu" ref={ref}>
      <button
        className="btn btn--icon btn--ghost"
        aria-label={label}
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={() => setOpen((v) => !v)}
      >
        {icon ?? <DotsIcon />}
      </button>
      {open && (
        <div className={`menu__list${up ? " menu__list--up" : ""}`} role="menu" ref={list}>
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
        </div>
      )}
    </div>
  )
}
