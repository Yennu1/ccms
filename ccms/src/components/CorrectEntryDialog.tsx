import { useEffect, useRef, useState } from 'react'
import { toast } from 'sonner'
import { useAuth } from '../contexts/AuthContext'
import { useMoney } from '../contexts/CurrencyContext'
import { useFinancePin } from '../contexts/FinancePinContext'
import { formatMonth } from '../lib/givingMonth'
import { correctEntry } from '../lib/financeEntry'
import type { EntryKind } from '../lib/financeEntry'

const FONT = "'IBM Plex Sans', system-ui, sans-serif"
const HEADING = "'Plus Jakarta Sans', system-ui, sans-serif"

interface Props {
  kind?: EntryKind
  entryId: string
  /** What the entry counts as now, with any earlier corrections. */
  amount: number
  /** A date in the closed month. */
  entryDate: string
  onCancel: () => void
  onDone: () => void
}

/** Fixes an entry in a closed month. The difference goes into that same month. */
export function CorrectEntryDialog({ kind = 'gift', entryId, amount, entryDate, onCancel, onDone }: Props) {
  const { user } = useAuth()
  const { formatMoney, amountStep, currencySymbol, symbolInset } = useMoney()
  const { runWithPin } = useFinancePin()
  const [right, setRight] = useState('')
  const [reason, setReason] = useState('')
  const [error, setError] = useState<{ field: 'amount' | 'reason' | 'form'; message: string } | null>(null)
  const [saving, setSaving] = useState(false)
  const amountRef = useRef<HTMLInputElement>(null)
  const reasonRef = useRef<HTMLInputElement>(null)

  const month = formatMonth(entryDate)
  const value = right.trim() === '' ? NaN : Math.round(Number(right) * 100) / 100
  const difference = Math.round((value - amount) * 100) / 100

  const close = () => { if (!saving) onCancel() }

  useEffect(() => { amountRef.current?.focus() }, [])
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      // The PIN popup can open on top of this one, and closes itself.
      if (e.key === 'Escape' && !document.querySelector('[data-pin-dialog]')) close()
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  })

  const submit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!Number.isFinite(value) || value < 0 || difference === 0) {
      setError({ field: 'amount', message: difference === 0 ? 'That is already the amount' : 'Enter the right amount' })
      amountRef.current?.focus()
      return
    }
    if (!reason.trim()) {
      setError({ field: 'reason', message: 'Please give a reason' })
      reasonRef.current?.focus()
      return
    }
    setSaving(true)
    const result = await runWithPin(() => correctEntry(kind, entryId, value, reason.trim()))
    setSaving(false)
    if (result.cancelled) return
    if (result.error) {
      setError({ field: 'form', message: result.error.message })
      return
    }
    toast.success('Correction recorded')
    onDone()
  }

  const label: React.CSSProperties = { display: 'block', fontFamily: FONT, fontSize: 12, fontWeight: 500, color: 'var(--dm-text-body)', marginBottom: 6 }
  const text: React.CSSProperties = { fontFamily: FONT, fontSize: 13, color: 'var(--dm-text-body)', lineHeight: 1.55 }
  const input = (bad: boolean): React.CSSProperties => ({
    width: '100%', height: 38, boxSizing: 'border-box', borderRadius: 8, padding: '0 12px', outline: 'none',
    border: `0.5px solid ${bad ? '#EF4444' : 'var(--dm-border)'}`, background: 'var(--dm-bg-card)',
    fontFamily: FONT, fontSize: 13, color: 'var(--dm-text-ink)',
  })
  const button: React.CSSProperties = {
    height: 38, padding: '0 16px', borderRadius: 8, fontFamily: FONT, fontWeight: 600, fontSize: 13, cursor: saving ? 'not-allowed' : 'pointer',
  }
  const problem = (field: 'amount' | 'reason' | 'form') => error?.field === field && (
    <div role="alert" style={{ fontFamily: FONT, fontSize: 11.5, color: '#EF4444', marginTop: 4 }}>{error.message}</div>
  )

  return (
    <div
      onMouseDown={e => { if (e.target === e.currentTarget) close() }}
      style={{ position: 'fixed', inset: 0, zIndex: 200, background: 'rgba(15, 21, 43, 0.35)', backdropFilter: 'blur(7px)', WebkitBackdropFilter: 'blur(7px)', display: 'grid', placeItems: 'center', padding: 16, overflowY: 'auto' }}
    >
      <form
        onSubmit={submit}
        noValidate
        role="dialog"
        aria-modal="true"
        aria-labelledby="correct-title"
        style={{ width: 'min(440px, 100%)', boxSizing: 'border-box', background: 'var(--dm-bg-card)', borderRadius: 14, border: '0.5px solid var(--dm-border)', padding: 24, boxShadow: '0 20px 60px rgba(0,0,0,0.22)' }}
      >
        <h2 id="correct-title" style={{ margin: '0 0 8px', fontFamily: HEADING, fontWeight: 700, fontSize: 17, color: 'var(--dm-text-ink)' }}>Correct this {kind}</h2>
        <p style={{ ...text, margin: '0 0 18px' }}>
          The fix goes into {month}. {kind === 'gift' ? 'Income' : 'Spending'} for other months stays the same. Your name will be on it: <strong style={{ color: 'var(--dm-text-ink)' }}>{user?.full_name}</strong>
        </p>

        <label htmlFor="correct-amount" style={label}>What should the amount be?</label>
        <div style={{ position: 'relative' }}>
          <span aria-hidden="true" style={{ position: 'absolute', left: 12, top: '50%', transform: 'translateY(-50%)', fontFamily: "'IBM Plex Mono', monospace", fontSize: 13, color: 'var(--dm-text-muted)' }}>{currencySymbol}</span>
          <input
            ref={amountRef}
            id="correct-amount"
            type="number"
            min="0"
            step={amountStep}
            inputMode="decimal"
            autoComplete="off"
            value={right}
            aria-invalid={error?.field === 'amount'}
            onChange={e => { setRight(e.target.value); setError(null) }}
            style={{ ...input(error?.field === 'amount'), paddingLeft: symbolInset(13), fontFamily: "'IBM Plex Mono', monospace" }}
          />
        </div>
        {problem('amount') || (
          <div style={{ fontFamily: FONT, fontSize: 11.5, color: 'var(--dm-text-muted)', marginTop: 4 }}>
            It says {formatMoney(amount)} now. Type 0 if it should never have been recorded.
          </div>
        )}

        <label htmlFor="correct-reason" style={{ ...label, marginTop: 14 }}>Reason</label>
        <input
          ref={reasonRef}
          id="correct-reason"
          value={reason}
          maxLength={300}
          autoComplete="off"
          placeholder="e.g. Typed 600 instead of 500"
          aria-invalid={error?.field === 'reason'}
          onChange={e => { setReason(e.target.value); setError(null) }}
          style={input(error?.field === 'reason')}
        />
        {problem('reason')}

        {value >= 0 && difference !== 0 && (
          <div style={{ display: 'flex', justifyContent: 'space-between', gap: 16, marginTop: 16, padding: '12px 14px', borderRadius: 10, background: 'var(--dm-bg-muted)', ...text }}>
            <span>{difference > 0 ? 'Added to' : 'Taken out of'} {month}</span>
            <strong style={{ color: 'var(--dm-text-ink)', fontVariantNumeric: 'tabular-nums' }}>{formatMoney(Math.abs(difference))}</strong>
          </div>
        )}
        {problem('form')}

        <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 10, marginTop: 20 }}>
          <button type="button" onClick={close} disabled={saving} style={{ ...button, border: '0.5px solid var(--dm-border)', background: 'var(--dm-bg-card)', color: 'var(--dm-text-body)' }}>Cancel</button>
          <button type="submit" disabled={saving} style={{ ...button, border: 'none', background: '#4F6BED', color: '#fff', opacity: saving ? 0.6 : 1 }}>{saving ? 'Saving…' : 'Record correction'}</button>
        </div>
      </form>
    </div>
  )
}
