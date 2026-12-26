import { useEffect, useRef, useState } from 'react'
import { useAuth } from '../contexts/AuthContext'
import { useMoney } from '../contexts/CurrencyContext'
import { useFinancePin } from '../contexts/FinancePinContext'
import { roleLabel } from '../lib/roleLabel'
import { voidEntry } from '../lib/financeEntry'
import type { EntryKind } from '../lib/financeEntry'

const FONT = "'IBM Plex Sans', system-ui, sans-serif"
const HEADING = "'Plus Jakarta Sans', system-ui, sans-serif"
const RED = '#DC2626'

/** The red tilted stamp. Its parent needs position: relative. */
export function VoidStamp({ size = 46, animate = false }: { size?: number; animate?: boolean }) {
  return (
    <>
      <style>{`
        @keyframes void-stamp-hit {
          from { transform: translate(-50%, -50%) rotate(-14deg) scale(2.2); opacity: 0; }
          to   { transform: translate(-50%, -50%) rotate(-14deg) scale(1); opacity: 0.82; }
        }
        @media (prefers-reduced-motion: reduce) { .void-stamp { animation: none !important; } }
      `}</style>
      <div
        className="void-stamp"
        style={{
          position: 'absolute', top: '50%', left: '50%', transform: 'translate(-50%, -50%) rotate(-14deg)',
          border: `${Math.max(2, Math.round(size / 11))}px solid ${RED}`, color: RED, borderRadius: size / 4.6,
          fontFamily: HEADING, fontWeight: 800, fontSize: size, lineHeight: 1.2, letterSpacing: '0.18em',
          padding: `${size / 11}px ${size / 2.6}px ${size / 11}px ${size / 1.8}px`,
          opacity: 0.82, pointerEvents: 'none', whiteSpace: 'nowrap',
          animation: animate ? 'void-stamp-hit 0.28s cubic-bezier(0.2, 0.9, 0.3, 1.1) both' : undefined,
        }}
      >
        VOID
      </div>
    </>
  )
}

interface Props {
  kind?: EntryKind
  entryId: string
  amount: number
  /** Short facts shown above the reason, e.g. member, category, dates. */
  details: { label: string; value: string }[]
  /** Closed without voiding. */
  onCancel: () => void
  /** Voided, and the person has pressed Done. */
  onDone: () => void
}

export function VoidEntryDialog({ kind = 'gift', entryId, amount, details, onCancel, onDone }: Props) {
  const { user } = useAuth()
  const { formatMoney } = useMoney()
  const { runWithPin } = useFinancePin()
  const [reason, setReason] = useState('')
  const [error, setError] = useState('')
  const [saving, setSaving] = useState(false)
  const [voided, setVoided] = useState(false)
  const reasonRef = useRef<HTMLInputElement>(null)
  const doneRef = useRef<HTMLButtonElement>(null)

  const close = () => {
    if (saving) return
    if (voided) onDone()
    else onCancel()
  }

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return
      // The PIN popup can open on top of this one, and closes itself.
      if (document.querySelector('[data-pin-dialog]')) return
      // The pledge panel behind this also closes on Escape; only close the top one.
      e.stopImmediatePropagation()
      close()
    }
    window.addEventListener('keydown', onKeyDown, true)
    return () => window.removeEventListener('keydown', onKeyDown, true)
  })

  useEffect(() => { reasonRef.current?.focus() }, [])
  useEffect(() => { if (voided) doneRef.current?.focus() }, [voided])

  const submit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!reason.trim()) {
      setError('Please give a reason')
      reasonRef.current?.focus()
      return
    }
    setSaving(true)
    const result = await runWithPin(() => voidEntry(kind, entryId, reason.trim()))
    setSaving(false)
    if (result.cancelled) return
    if (result.error) setError(result.error.message)
    else setVoided(true)
  }

  const button: React.CSSProperties = {
    height: 38, padding: '0 16px', borderRadius: 8, fontFamily: FONT, fontWeight: 600, fontSize: 13, cursor: saving ? 'not-allowed' : 'pointer',
  }
  const text: React.CSSProperties = { fontFamily: FONT, fontSize: 13, color: 'var(--dm-text-body)', lineHeight: 1.55 }

  return (
    <div
      onMouseDown={e => { if (e.target === e.currentTarget) close() }}
      style={{ position: 'fixed', inset: 0, zIndex: 200, background: 'rgba(15, 21, 43, 0.35)', backdropFilter: 'blur(7px)', WebkitBackdropFilter: 'blur(7px)', display: 'grid', placeItems: 'center', padding: 16, overflowY: 'auto' }}
    >
      <form
        onSubmit={submit}
        role="dialog"
        aria-modal="true"
        aria-labelledby="void-title"
        style={{ width: 'min(440px, 100%)', boxSizing: 'border-box', background: 'var(--dm-bg-card)', borderRadius: 14, border: '0.5px solid var(--dm-border)', padding: 24, boxShadow: '0 20px 60px rgba(0,0,0,0.22)' }}
      >
        <h2 id="void-title" style={{ margin: '0 0 16px', fontFamily: HEADING, fontWeight: 700, fontSize: 17, color: 'var(--dm-text-ink)' }}>
          {voided ? 'Entry voided' : 'Void this entry?'}
        </h2>

        <div style={{ position: 'relative', background: 'var(--dm-bg-muted)', borderRadius: 10, padding: 16, marginBottom: 16, overflow: 'hidden' }}>
          <div style={{ fontFamily: HEADING, fontWeight: 700, fontSize: 24, color: 'var(--dm-text-ink)', marginBottom: 10 }}>{formatMoney(amount)}</div>
          {details.map(d => (
            <div key={d.label} style={{ display: 'flex', justifyContent: 'space-between', gap: 16, padding: '4px 0', fontFamily: FONT, fontSize: 13 }}>
              <span style={{ color: 'var(--dm-text-secondary)' }}>{d.label}</span>
              <span style={{ color: 'var(--dm-text-ink)', fontWeight: 500, textAlign: 'right' }}>{d.value}</span>
            </div>
          ))}
          {voided && <VoidStamp animate />}
        </div>

        {voided ? (
          <>
            <div role="status" style={{ ...text, marginBottom: 20 }}>
              <strong style={{ color: 'var(--dm-text-ink)' }}>Voided by {user?.full_name}</strong>
              <div>{roleLabel(user?.role)}</div>
              <div>Reason: {reason.trim()}</div>
            </div>
            <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
              <button ref={doneRef} type="button" onClick={onDone} style={{ ...button, border: 'none', background: '#4F6BED', color: '#fff' }}>Done</button>
            </div>
          </>
        ) : (
          <>
            <p style={{ ...text, margin: '0 0 14px' }}>
              It stays on record but stops counting in every total. This can't be undone. Your name will be on it: <strong style={{ color: 'var(--dm-text-ink)' }}>{user?.full_name}</strong>
            </p>
            <label htmlFor="void-reason" style={{ display: 'block', fontFamily: FONT, fontSize: 12, fontWeight: 500, color: 'var(--dm-text-body)', marginBottom: 6 }}>Reason</label>
            <input
              ref={reasonRef}
              id="void-reason"
              value={reason}
              maxLength={300}
              autoComplete="off"
              placeholder="e.g. Entered twice"
              aria-invalid={!!error}
              onChange={e => { setReason(e.target.value); setError('') }}
              style={{ width: '100%', height: 38, boxSizing: 'border-box', borderRadius: 8, padding: '0 12px', outline: 'none', border: `0.5px solid ${error ? '#EF4444' : 'var(--dm-border)'}`, background: 'var(--dm-bg-card)', fontFamily: FONT, fontSize: 13, color: 'var(--dm-text-ink)' }}
            />
            {error && <div role="alert" style={{ fontFamily: FONT, fontSize: 11.5, color: '#EF4444', marginTop: 4 }}>{error}</div>}
            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 10, marginTop: 20 }}>
              <button type="button" onClick={close} disabled={saving} style={{ ...button, border: '0.5px solid var(--dm-border)', background: 'var(--dm-bg-card)', color: 'var(--dm-text-body)' }}>Keep entry</button>
              <button type="submit" disabled={saving} style={{ ...button, border: 'none', background: RED, color: '#fff', opacity: saving ? 0.6 : 1 }}>{saving ? 'Voiding…' : 'Void entry'}</button>
            </div>
          </>
        )}
      </form>
    </div>
  )
}
