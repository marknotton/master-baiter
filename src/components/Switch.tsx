// ── iOS-style light switch ────
type Props = { checked: boolean; onChange: (on: boolean) => void; label: string }

export function Switch({ checked, onChange, label }: Props) {
  return (
    <button type="button" role="switch" aria-checked={checked} aria-label={label} className="switch" onClick={() => onChange(!checked)}>
      <span className="switch__knob" />
    </button>
  )
}
