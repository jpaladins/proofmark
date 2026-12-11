import { useId } from 'react'
import { useT } from '../LangContext'

/** The checkbox that asks for a DigiCert document timestamp on the PDF being issued. */
export function TimestampOption({
  checked,
  onChange,
  disabled,
}: {
  checked: boolean
  onChange: (checked: boolean) => void
  disabled?: boolean
}) {
  const id = useId()
  const t = useT().timestamp
  return (
    <div className="flex items-start gap-2.5">
      <input
        id={id}
        type="checkbox"
        checked={checked}
        disabled={disabled}
        onChange={(e) => onChange(e.target.checked)}
        aria-describedby={`${id}-hint`}
        className="mt-0.5 size-4 shrink-0 accent-emerald"
      />
      <div className="min-w-0">
        <label htmlFor={id} className="text-sm font-medium text-ink">
          {t.label}
        </label>
        <p id={`${id}-hint`} className="mt-0.5 text-xs text-muted">
          {t.hint}
        </p>
      </div>
    </div>
  )
}
