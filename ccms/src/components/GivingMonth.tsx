import { useEffect, useRef, useState } from 'react'
import { MAX_MONTHS_AHEAD, MONTH_NAMES, formatMonth, monthIndex, monthValue } from '../lib/givingMonth'

const FONT = "'IBM Plex Sans', system-ui, sans-serif"

const labelStyle: React.CSSProperties = {
  fontFamily: FONT, fontSize: 12, fontWeight: 500, color: 'var(--dm-text-body)',
  display: 'block', marginBottom: 6,
}
const fieldStyle: React.CSSProperties = {
  width: '100%', height: 38, borderRadius: 8, boxSizing: 'border-box', padding: '0 12px',
  border: '0.5px solid var(--dm-border)', background: 'var(--dm-bg-card)',
  fontFamily: FONT, fontSize: 13, color: 'var(--dm-text-ink)', outline: 'none',
}
const errorStyle: React.CSSProperties = {
  fontFamily: FONT, fontSize: 11.5, color: '#EF4444', marginTop: 4,
}

/** Sits under the date received. */
export function GivingMonthToggle({ on, onChange }: { on: boolean; onChange: (on: boolean) => void }) {
  return (
    <div style={{ display: 'flex', alignItems: 'center', gap: 12, marginTop: 18 }}>
      <button
        type="button"
        role="switch"
        aria-checked={on}
        aria-labelledby="giving-month-toggle"
        onClick={() => onChange(!on)}
        style={{ width: 40, height: 22, borderRadius: 999, flexShrink: 0, padding: 0, background: on ? '#4F6BED' : '#E5E7EB', border: 'none', cursor: 'pointer', position: 'relative', transition: 'background 0.15s' }}
      >
        <span style={{ position: 'absolute', top: 3, left: on ? 21 : 3, width: 16, height: 16, borderRadius: '50%', background: '#fff', transition: 'left 0.15s', boxShadow: '0 1px 3px rgba(0,0,0,0.18)' }} />
      </button>
      <span id="giving-month-toggle" style={{ fontFamily: FONT, fontSize: 13, fontWeight: 500, color: 'var(--dm-text-body)' }}>
        This giving is for another month
      </span>
    </div>
  )
}

interface CardProps {
  receivedDate: string
  month?: string
  note?: string
  monthError?: string
  noteError?: string
  onMonthChange: (month: string) => void
  onNoteChange: (note: string) => void
}

/** Its own card, shown only while the toggle is on. */
export function GivingMonthCard({
  receivedDate, month, note, monthError, noteError, onMonthChange, onNoteChange,
}: CardProps) {
  return (
    <div
      role="group"
      aria-labelledby="giving-month-title"
      style={{ background: 'var(--dm-bg-card)', border: '0.5px solid var(--dm-border)', borderRadius: 12, padding: 20, marginBottom: 16 }}
    >
      <div id="giving-month-title" style={{ fontFamily: FONT, fontWeight: 600, fontSize: 11, textTransform: 'uppercase', letterSpacing: '0.12em', color: 'var(--dm-text-muted)', marginBottom: 14 }}>
        Giving for another month
      </div>
      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 14 }}>
        <div>
          <label htmlFor="credit-month" style={labelStyle}>Month it is for</label>
          <MonthPicker receivedDate={receivedDate} value={month} invalid={!!monthError} onChange={onMonthChange} />
          {monthError && <div role="alert" style={errorStyle}>{monthError}</div>}
        </div>
        <div>
          <label htmlFor="credit-note" style={labelStyle}>Reason</label>
          <input
            id="credit-note"
            type="text"
            value={note ?? ''}
            placeholder="e.g. Paid ahead before travelling"
            onChange={e => onNoteChange(e.target.value)}
            style={{ ...fieldStyle, borderColor: noteError ? '#EF4444' : 'var(--dm-border)' }}
          />
          {noteError && <div role="alert" style={errorStyle}>{noteError}</div>}
        </div>
      </div>
    </div>
  )
}

interface PickerProps {
  receivedDate: string
  value?: string
  invalid: boolean
  onChange: (month: string) => void
}

function MonthPicker({ receivedDate, value, invalid, onChange }: PickerProps) {
  const selected = monthIndex(value)
  const first = monthIndex(receivedDate) ?? monthIndex(new Date().toISOString())!
  const last = first + MAX_MONTHS_AHEAD

  const [open, setOpen] = useState(false)
  const [year, setYear] = useState(0)
  const wrapRef = useRef<HTMLDivElement>(null)
  const triggerRef = useRef<HTMLButtonElement>(null)
  const popupRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (!open) return
    popupRef.current?.scrollIntoView({ block: 'nearest' })
    const onPointerDown = (e: PointerEvent) => {
      if (!wrapRef.current?.contains(e.target as Node)) setOpen(false)
    }
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return
      setOpen(false)
      triggerRef.current?.focus()
    }
    document.addEventListener('pointerdown', onPointerDown)
    document.addEventListener('keydown', onKeyDown)
    return () => {
      document.removeEventListener('pointerdown', onPointerDown)
      document.removeEventListener('keydown', onKeyDown)
    }
  }, [open])

  const toggle = () => {
    // Opens on the chosen month's year, or the year the money was received.
    if (!open) setYear(Math.floor((selected ?? first) / 12))
    setOpen(!open)
  }

  const arrow = (label: string, step: number, disabled: boolean, path: string) => (
    <button
      type="button"
      aria-label={label}
      disabled={disabled}
      onClick={() => setYear(year + step)}
      style={{ width: 32, height: 32, borderRadius: 8, border: 'none', background: 'none', display: 'grid', placeItems: 'center', color: 'var(--dm-text-body)', cursor: disabled ? 'default' : 'pointer', opacity: disabled ? 0.25 : 1 }}
    >
      <svg width="14" height="14" viewBox="0 0 16 16" fill="none" aria-hidden="true">
        <path d={path} stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
    </button>
  )

  return (
    <div ref={wrapRef} style={{ position: 'relative' }}>
      <button
        ref={triggerRef}
        id="credit-month"
        type="button"
        aria-haspopup="dialog"
        aria-expanded={open}
        onClick={toggle}
        style={{ ...fieldStyle, display: 'flex', alignItems: 'center', justifyContent: 'space-between', cursor: 'pointer', textAlign: 'left', borderColor: invalid ? '#EF4444' : open ? '#4F6BED' : 'var(--dm-border)', color: selected === null ? 'var(--dm-text-muted)' : 'var(--dm-text-ink)' }}
      >
        {selected === null ? 'Choose a month' : formatMonth(value)}
        <svg width="14" height="14" viewBox="0 0 16 16" fill="none" aria-hidden="true">
          <path d="M2 4h12v10H2zM2 7h12M5 2v3M11 2v3" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      </button>

      {open && (
        <div
          ref={popupRef}
          role="dialog"
          aria-label="Choose the month"
          style={{ position: 'absolute', top: 44, left: 0, zIndex: 60, scrollMarginBottom: 80, width: 280, padding: 10, borderRadius: 10, background: 'var(--dm-bg-card)', border: '0.5px solid var(--dm-border)', boxShadow: '0 8px 24px rgba(0,0,0,0.14)' }}
        >
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
            {arrow('Previous year', -1, year * 12 <= first, 'M10 3L5 8l5 5')}
            <span aria-live="polite" style={{ fontFamily: FONT, fontWeight: 600, fontSize: 14, color: 'var(--dm-text-ink)' }}>{year}</span>
            {arrow('Next year', 1, year * 12 + 11 >= last, 'M6 3l5 5-5 5')}
          </div>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 4, marginTop: 6 }}>
            {MONTH_NAMES.map((name, i) => {
              const index = year * 12 + i
              const disabled = index < first || index > last
              const active = index === selected
              return (
                <button
                  key={name}
                  type="button"
                  aria-label={`${name} ${year}`}
                  aria-pressed={active}
                  disabled={disabled}
                  onClick={() => { onChange(monthValue(index)); setOpen(false); triggerRef.current?.focus() }}
                  style={{
                    height: 38, borderRadius: 8, fontFamily: FONT, fontWeight: 500, fontSize: 13,
                    border: index === first && !active ? '1px solid var(--dm-border)' : '1px solid transparent',
                    background: active ? '#4F6BED' : 'none',
                    color: active ? '#fff' : disabled ? 'var(--dm-text-muted)' : 'var(--dm-text-ink)',
                    opacity: disabled ? 0.45 : 1, cursor: disabled ? 'default' : 'pointer',
                  }}
                >
                  {name.slice(0, 3)}
                </button>
              )
            })}
          </div>
        </div>
      )}
    </div>
  )
}
