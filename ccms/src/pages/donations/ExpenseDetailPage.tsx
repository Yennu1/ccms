import { useEffect, useState } from 'react'
import { useNavigate, useParams } from 'react-router-dom'
import { CorrectEntryDialog } from '../../components/CorrectEntryDialog'
import { EntryHistory } from '../../components/EntryHistory'
import { VoidEntryDialog, VoidStamp } from '../../components/VoidEntryDialog'
import { useMoney } from '../../contexts/CurrencyContext'
import { useFinancePin } from '../../contexts/FinancePinContext'
import { formatWhen } from '../../lib/financeActivity'
import { formatDay, formatMonth, isMonthClosed, monthClosesOn } from '../../lib/givingMonth'
import { roleLabel } from '../../lib/roleLabel'
import { supabase } from '../../lib/supabase'

const FONT = "'IBM Plex Sans', system-ui, sans-serif"
const HEADING = "'Plus Jakarta Sans', system-ui, sans-serif"
const METHODS: Record<string, string> = {
  cash: 'Cash', momo: 'Mobile Money', bank_transfer: 'Bank Transfer', cheque: 'Cheque',
}

interface Expense {
  id: string
  amount: number
  payment_method: string
  expense_date: string
  notes: string | null
  created_at: string
  is_voided: boolean
  voided_at: string | null
  voided_by_name: string | null
  voided_by_role: string | null
  void_reason: string | null
  corrects_id: string | null
  transaction_categories: { name: string } | null
  branches: { name: string } | null
  recorder: { full_name: string } | null
}

interface Correction { id: string; amount: number; created_at: string; notes: string | null }

const COLUMNS = `
  id, amount, payment_method, expense_date, notes, created_at,
  is_voided, voided_at, voided_by_name, voided_by_role, void_reason, corrects_id,
  transaction_categories(name), branches(name), recorder:profiles!expenses_recorded_by_fkey(full_name)
`

export function ExpenseDetailPage() {
  const { id } = useParams<{ id: string }>()
  const navigate = useNavigate()
  const { formatMoney } = useMoney()
  const { ensurePin } = useFinancePin()
  // Which expense this is, so moving to a linked one never shows the old figures.
  const [loaded, setLoaded] = useState<{ id: string; expense: Expense | null; corrections: Correction[] } | null>(null)
  const [reload, setReload] = useState(0)
  const [open, setOpen] = useState<'void' | 'correct' | null>(null)

  useEffect(() => {
    if (!id) return
    let cancelled = false
    Promise.all([
      supabase.from('expenses').select(COLUMNS).eq('id', id).maybeSingle(),
      supabase.from('expenses').select('id, amount, created_at, notes')
        .eq('corrects_id', id).eq('is_voided', false).order('created_at'),
    ]).then(([entry, fixes]) => {
      if (cancelled) return
      setLoaded({
        id,
        expense: entry.error || fixes.error ? null : entry.data as unknown as Expense | null,
        corrections: (fixes.data ?? []) as Correction[],
      })
    })
    return () => { cancelled = true }
  }, [id, reload])

  const message: React.CSSProperties = { padding: '80px 0', textAlign: 'center', fontFamily: FONT, fontSize: 13, color: 'var(--dm-text-secondary)' }
  const button: React.CSSProperties = {
    height: 34, padding: '0 14px', borderRadius: 8, border: '0.5px solid var(--dm-border)', background: 'var(--dm-bg-card)',
    fontFamily: FONT, fontWeight: 600, fontSize: 13, color: 'var(--dm-text-body)', cursor: 'pointer',
  }
  const link: React.CSSProperties = {
    background: 'none', border: 'none', padding: 0, fontFamily: FONT, fontSize: 13, fontWeight: 600, color: '#4F6BED', cursor: 'pointer',
  }

  if (!loaded || loaded.id !== id) return <div style={message}>Loading…</div>
  const { expense, corrections } = loaded
  if (!expense) {
    return (
      <div style={message}>
        This expense couldn't be found. <button type="button" onClick={() => navigate('/donations/expenses')} style={link}>Back to expenses</button>
      </div>
    )
  }

  const isCorrection = !!expense.corrects_id
  const isClosed = isMonthClosed(expense.expense_date)
  const amountNow = corrections.reduce((total, c) => total + Number(c.amount), Number(expense.amount))
  const category = expense.transaction_categories?.name ?? 'Uncategorised'
  const withPin = async (action: () => void) => { if (await ensurePin()) action() }

  const row = (label: string, value: React.ReactNode, note?: string | null) => (
    <div style={{ display: 'flex', justifyContent: 'space-between', gap: 16, padding: '10px 0', borderBottom: '0.5px solid var(--dm-border-soft)', fontFamily: FONT, fontSize: 13 }}>
      <span style={{ color: 'var(--dm-text-secondary)', flexShrink: 0 }}>{label}</span>
      <div style={{ textAlign: 'right', color: 'var(--dm-text-ink)', fontWeight: 500, overflowWrap: 'anywhere' }}>
        {value}
        {note && <div style={{ marginTop: 1, fontWeight: 400, fontSize: 12, color: 'var(--dm-text-secondary)' }}>{note}</div>}
      </div>
    </div>
  )

  return (
    <div style={{ maxWidth: 760 }}>
      <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 12, marginBottom: 24 }}>
        <button type="button" aria-label="Back" onClick={() => navigate('/donations/expenses')} style={{ ...button, width: 32, height: 32, padding: 0, display: 'grid', placeItems: 'center' }}>
          <svg width="14" height="14" viewBox="0 0 16 16" fill="none" aria-hidden="true"><path d="M10 3L5 8l5 5" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" /></svg>
        </button>
        <h1 style={{ flex: 1, margin: 0, fontFamily: HEADING, fontWeight: 700, fontSize: 20, letterSpacing: '-0.015em', color: 'var(--dm-text-ink)' }}>
          {isCorrection ? 'Expense correction' : 'Expense'}
        </h1>
        {!expense.is_voided && (
          <div style={{ display: 'flex', gap: 8 }}>
            {!isClosed && !isCorrection && (
              <button type="button" style={button} onClick={() => void withPin(() => navigate(`/donations/expenses/${id}/edit`))}>Edit</button>
            )}
            {!isClosed && (
              <button type="button" style={button} onClick={() => void withPin(() => setOpen('void'))}>Void</button>
            )}
            {isClosed && !isCorrection && (
              <button type="button" style={{ ...button, border: 'none', background: '#4F6BED', color: '#fff' }} onClick={() => void withPin(() => setOpen('correct'))}>Correct</button>
            )}
          </div>
        )}
      </div>

      {expense.is_voided && (
        <div role="status" style={{ marginBottom: 20, padding: '14px 18px', borderRadius: 12, border: '0.5px solid #FCA5A5', background: 'rgba(220, 38, 38, 0.06)', fontFamily: FONT, fontSize: 13, lineHeight: 1.6, color: 'var(--dm-text-body)' }}>
          <strong style={{ color: '#DC2626' }}>Voided by {expense.voided_by_name ?? 'a removed account'}</strong>
          <div>{[roleLabel(expense.voided_by_role), expense.voided_at && formatWhen(expense.voided_at)].filter(Boolean).join(' · ')}</div>
          <div>Reason: {expense.void_reason}</div>
        </div>
      )}

      <div style={{ background: 'var(--dm-bg-card)', border: '0.5px solid var(--dm-border)', borderRadius: 12, overflow: 'hidden', marginBottom: 16 }}>
        <div style={{ position: 'relative', overflow: 'hidden', padding: '22px 24px', borderBottom: '0.5px solid var(--dm-border-soft)' }}>
          {expense.is_voided && <VoidStamp size={40} />}
          <div style={{ fontFamily: FONT, fontSize: 12.5, color: 'var(--dm-text-secondary)' }}>{category}</div>
          <div style={{ marginTop: 2, fontFamily: HEADING, fontWeight: 700, fontSize: 34, letterSpacing: '-0.025em', color: 'var(--dm-text-ink)', fontVariantNumeric: 'tabular-nums' }}>{formatMoney(expense.amount)}</div>
        </div>
        <div style={{ padding: '4px 24px 12px' }}>
          {row('Date', formatDay(expense.expense_date))}
          {!expense.is_voided && row(
            isClosed ? 'Locked' : 'Can be changed until',
            `${isClosed ? `${formatMonth(expense.expense_date)} closed on ` : ''}${formatDay(monthClosesOn(expense.expense_date))}`,
          )}
          {corrections.map(c => (
            <div key={c.id}>
              {row(
                `Corrected ${formatDay(new Date(c.created_at))}`,
                <button type="button" style={link} onClick={() => navigate(`/donations/expenses/${c.id}`)}>{Number(c.amount) > 0 && '+'}{formatMoney(c.amount)}</button>,
                c.notes,
              )}
            </div>
          ))}
          {corrections.length > 0 && row('Amount after corrections', <strong>{formatMoney(amountNow)}</strong>)}
          {isCorrection && row('Corrects', <button type="button" style={link} onClick={() => navigate(`/donations/expenses/${expense.corrects_id}`)}>View the original expense</button>)}
          {row('Payment method', METHODS[expense.payment_method] ?? expense.payment_method)}
          {expense.branches && row('Branch', expense.branches.name)}
          {expense.notes && row(isCorrection ? 'Reason' : 'Notes', expense.notes)}
          {row('Recorded by', expense.recorder?.full_name ?? '—', formatWhen(expense.created_at))}
        </div>
      </div>

      <EntryHistory key={`${id}-${reload}`} kind="expense" entryId={expense.id} />

      {open === 'correct' && (
        <CorrectEntryDialog
          kind="expense"
          entryId={expense.id}
          amount={amountNow}
          entryDate={expense.expense_date}
          onCancel={() => setOpen(null)}
          onDone={() => { setOpen(null); setReload(n => n + 1) }}
        />
      )}
      {open === 'void' && (
        <VoidEntryDialog
          kind="expense"
          entryId={expense.id}
          amount={expense.amount}
          details={[
            { label: 'Category', value: category },
            { label: 'Date', value: formatDay(expense.expense_date) },
            ...(expense.notes ? [{ label: isCorrection ? 'Reason' : 'Notes', value: expense.notes }] : []),
          ]}
          onCancel={() => setOpen(null)}
          onDone={() => { setOpen(null); setReload(n => n + 1) }}
        />
      )}
    </div>
  )
}
