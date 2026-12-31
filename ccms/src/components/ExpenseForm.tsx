import type { UseFormReturn } from 'react-hook-form'
import { z } from 'zod'
import { useAuth } from '../contexts/AuthContext'
import { useMoney } from '../contexts/CurrencyContext'
import { closedMonthMessage, formatDay, formatMonth, isMonthClosed, monthClosesOn } from '../lib/givingMonth'
import { FormSaveBar } from './FormSaveBar'

/** The Record Expense and Edit Expense pages. Same look as Record Giving. */

// eslint-disable-next-line react-refresh/only-export-components
export const expenseFields = {
  category_id:    z.string().min(1, 'Please select a category'),
  amount:         z.number({ message: 'Please enter an amount' }).min(0.01, 'Amount must be greater than 0'),
  payment_method: z.enum(['cash', 'momo', 'bank_transfer', 'cheque']),
  branch_id:      z.string().optional(),
  expense_date:   z.string().min(1, 'Please select a date').superRefine((date, ctx) => {
    if (isMonthClosed(date)) ctx.addIssue({ code: z.ZodIssueCode.custom, message: closedMonthMessage(date) })
  }),
  notes:          z.string().optional(),
}

export type ExpenseFormValues = z.infer<z.ZodObject<typeof expenseFields>> & { change_reason?: string }

const METHOD_LABELS = { cash: 'Cash', momo: 'Mobile Money', bank_transfer: 'Bank Transfer', cheque: 'Cheque' }
const METHODS = ['cash', 'momo', 'bank_transfer', 'cheque'] as const

// Navy, Indigo, Periwinkle, Gold, Green, Teal, the same as on the Expenses page
const CATEGORY_PALETTE = [
  { dot: '#1B2352', bg: '#E9EAF3', color: '#1B2352' },
  { dot: '#4F6BED', bg: '#EEF1FE', color: '#3348C7' },
  { dot: '#7B93F5', bg: '#F0F1FE', color: '#5B63C7' },
  { dot: '#C8964A', bg: '#FEF6E5', color: '#8A6418' },
  { dot: '#22C55E', bg: '#DCFCE7', color: '#166534' },
  { dot: '#0F766E', bg: '#F0FDFA', color: '#0F766E' },
]

function getCategoryStyle(categoryId: string) {
  let hash = 0
  for (let i = 0; i < categoryId.length; i++) hash = categoryId.charCodeAt(i) + ((hash << 5) - hash)
  return CATEGORY_PALETTE[Math.abs(hash) % CATEGORY_PALETTE.length]
}

const SANS = "'IBM Plex Sans', system-ui, sans-serif"
const MONO = "'IBM Plex Mono', monospace"
const card: React.CSSProperties = { background: 'var(--dm-bg-card)', border: '0.5px solid var(--dm-border)', borderRadius: 12, padding: 20, marginBottom: 16 }
const sectionLabel: React.CSSProperties = { display: 'block', fontFamily: SANS, fontWeight: 600, fontSize: 11, textTransform: 'uppercase', letterSpacing: '0.12em', color: 'var(--dm-text-muted)', marginBottom: 14 }
const fieldLabel: React.CSSProperties = { fontFamily: SANS, fontSize: 12, fontWeight: 500, color: 'var(--dm-text-body)', display: 'block', marginBottom: 6 }
const errorStyle: React.CSSProperties = { fontFamily: SANS, fontSize: 11.5, color: '#EF4444', marginTop: 4 }
const inputBase: React.CSSProperties = {
  width: '100%', height: 38, borderRadius: 8, border: '0.5px solid var(--dm-border)', background: 'var(--dm-bg-card)',
  fontFamily: SANS, fontSize: 13, color: 'var(--dm-text-ink)', padding: '0 12px', boxSizing: 'border-box', outline: 'none', transition: 'border-color 0.15s',
}

interface Props {
  title: string
  subtitle: string
  form: UseFormReturn<ExpenseFormValues>
  categories: { id: string; name: string }[]
  branches: { id: string; name: string }[]
  loading?: boolean
  submitting: boolean
  saveLabel: string
  /** Who the record will carry, filled in by itself from the person signed in. */
  recordedBy?: string
  onBack: () => void
  onSave: (data: ExpenseFormValues) => void
  onSaveAnother?: (data: ExpenseFormValues) => void
  /** An edit has to say why. */
  askReason?: boolean
}

export function ExpenseForm({ title, subtitle, form, categories, branches, loading = false, submitting, saveLabel, recordedBy, onBack, onSave, onSaveAnother, askReason = false }: Props) {
  const { user } = useAuth()
  const { amountStep, currencySymbol, formatMoney, symbolInset } = useMoney()
  const { register, handleSubmit, setValue, watch, formState: { errors } } = form
  const isSuperAdmin = user?.role === 'super_admin'

  const categoryId = watch('category_id')
  const amount     = watch('amount')
  const method     = watch('payment_method')
  const branchId   = watch('branch_id')
  const date       = watch('expense_date')
  const notes      = watch('notes')?.trim()

  const category = categories.find(c => c.id === categoryId)
  const branch   = branches.find(b => b.id === (isSuperAdmin ? branchId : user?.branch_id))
  const pill     = category && getCategoryStyle(category.id)

  return (
    <>
      <style>{`
        .xf-input:focus { border-color: #4F6BED !important; }
        .xf-method:hover { opacity: 0.85; }
      `}</style>

      <div style={{ display: 'flex', alignItems: 'center', gap: 12, marginBottom: 20 }}>
        <button
          type="button"
          onClick={onBack}
          style={{ width: 32, height: 32, borderRadius: 8, border: '0.5px solid var(--dm-border)', background: 'var(--dm-bg-card)', display: 'grid', placeItems: 'center', cursor: 'pointer', color: 'var(--dm-text-secondary)', flexShrink: 0 }}
          aria-label="Back"
        >
          <svg width="14" height="14" viewBox="0 0 16 16" fill="none">
            <path d="M10 3L5 8l5 5" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
        </button>
        <div>
          <h1 style={{ fontFamily: "'Plus Jakarta Sans', system-ui, sans-serif", fontWeight: 700, fontSize: 20, color: 'var(--dm-text-ink)', letterSpacing: '-0.015em', margin: 0 }}>{title}</h1>
          <p style={{ fontFamily: SANS, fontSize: 13, color: 'var(--dm-text-secondary)', margin: '2px 0 0' }}>{subtitle}</p>
        </div>
      </div>

      <form onSubmit={handleSubmit(onSave)}>
        <div className="form-with-preview">
          <div>
            <div style={card}>
              <div style={sectionLabel}>Expense Details</div>

              <label htmlFor="category_id" style={fieldLabel}>Category</label>
              <select id="category_id" className="xf-input" disabled={loading} {...register('category_id')} style={{ ...inputBase, cursor: 'pointer' }}>
                <option value="">{loading ? 'Loading categories…' : 'Select a category'}</option>
                {categories.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
              </select>
              {errors.category_id && <div role="alert" style={errorStyle}>{errors.category_id.message}</div>}

              <label htmlFor="amount" style={{ ...fieldLabel, marginTop: 20 }}>Amount</label>
              <div style={{ position: 'relative' }}>
                <span style={{ position: 'absolute', left: 12, top: '50%', transform: 'translateY(-50%)', fontFamily: MONO, fontSize: 18, fontWeight: 500, color: '#9CA3AF', pointerEvents: 'none' }}>{currencySymbol}</span>
                <input
                  id="amount"
                  className="xf-input"
                  type="number"
                  min="0"
                  step={amountStep}
                  placeholder="0.00"
                  {...register('amount', { valueAsNumber: true })}
                  style={{ ...inputBase, height: 50, paddingLeft: symbolInset(18), fontFamily: MONO, fontSize: 22, fontWeight: 600, letterSpacing: '-0.01em' }}
                />
              </div>
              {errors.amount && <div role="alert" style={errorStyle}>{errors.amount.message}</div>}

              <label htmlFor="notes" style={{ ...fieldLabel, marginTop: 20 }}>What was it for? <span style={{ color: '#9CA3AF', fontWeight: 400 }}>(optional)</span></label>
              <input id="notes" className="xf-input" type="text" autoComplete="off" placeholder="e.g. December electricity bill" {...register('notes')} style={inputBase} />

              <div id="method-label" style={{ ...fieldLabel, marginTop: 20 }}>Payment Method</div>
              <div className="form-methods" role="group" aria-labelledby="method-label">
                {METHODS.map(m => (
                  <button
                    key={m}
                    type="button"
                    className="xf-method"
                    aria-pressed={method === m}
                    onClick={() => setValue('payment_method', m)}
                    style={{
                      height: 38, borderRadius: 8, cursor: 'pointer',
                      border: method === m ? '1.5px solid #1B2352' : '1.5px solid var(--dm-border)',
                      background: method === m ? '#1B2352' : 'var(--dm-bg-card)',
                      color: method === m ? '#fff' : 'var(--dm-text-secondary)',
                      fontFamily: SANS, fontWeight: 600, fontSize: 12.5, transition: 'all 0.12s',
                    }}
                  >
                    {METHOD_LABELS[m]}
                  </button>
                ))}
              </div>
            </div>

            <div style={card}>
              <div style={sectionLabel}>{isSuperAdmin ? <>Branch &amp; Date</> : 'Date'}</div>
              <div className="form-pair">
                {isSuperAdmin && (
                  <div>
                    <label htmlFor="branch_id" style={fieldLabel}>Branch</label>
                    <select id="branch_id" className="xf-input" {...register('branch_id')} style={{ ...inputBase, cursor: 'pointer' }}>
                      <option value="">Select a branch</option>
                      {branches.map(b => <option key={b.id} value={b.id}>{b.name}</option>)}
                    </select>
                    {errors.branch_id && <div role="alert" style={errorStyle}>{errors.branch_id.message}</div>}
                  </div>
                )}
                <div>
                  <label htmlFor="expense_date" style={fieldLabel}>Date paid</label>
                  <input id="expense_date" className="xf-input" type="date" {...register('expense_date')} style={{ ...inputBase, fontFamily: MONO }} />
                  {(errors.expense_date || isMonthClosed(date)) && (
                    <div role="alert" style={errorStyle}>{errors.expense_date?.message ?? closedMonthMessage(date)}</div>
                  )}
                </div>
              </div>
            </div>

            {askReason && (
              <div style={card}>
                <label htmlFor="change_reason" style={sectionLabel}>Reason for this change</label>
                <input id="change_reason" className="xf-input" type="text" maxLength={300} autoComplete="off" placeholder="e.g. Amount was typed wrongly" {...register('change_reason')} style={inputBase} />
                {errors.change_reason && <div role="alert" style={errorStyle}>{errors.change_reason.message}</div>}
              </div>
            )}
          </div>

          <div className="form-preview">
            <div style={{ background: 'var(--form-preview-bg)', border: '0.5px solid var(--form-preview-border)', borderRadius: 12, padding: 20 }}>
              <div style={sectionLabel}>Preview</div>
              <div style={{ background: 'var(--dm-bg-card)', border: '0.5px solid var(--dm-border)', borderRadius: 10, overflow: 'hidden' }}>
                <div style={{ padding: '14px 16px', borderBottom: '1px dashed var(--dm-border)' }}>
                  <div style={{ fontFamily: SANS, fontSize: 10, letterSpacing: '0.14em', textTransform: 'uppercase', color: '#9CA3AF', marginBottom: 10 }}>Expense Record</div>
                  <div style={{ fontFamily: "'Plus Jakarta Sans', system-ui, sans-serif", fontWeight: 700, fontSize: 30, color: 'var(--dm-text-ink)', letterSpacing: '-0.02em', lineHeight: 1.1, fontVariantNumeric: 'tabular-nums', overflowWrap: 'anywhere' }}>
                    {formatMoney(amount > 0 ? amount : 0)}
                  </div>
                  {pill && (
                    <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5, marginTop: 8, padding: '3px 9px', borderRadius: 999, background: pill.bg, color: pill.color, fontFamily: SANS, fontWeight: 600, fontSize: 11.5 }}>
                      <span style={{ width: 5, height: 5, borderRadius: '50%', background: pill.dot }} />
                      {category.name}
                    </span>
                  )}
                </div>
                <div style={{ padding: '14px 16px', display: 'flex', flexDirection: 'column', gap: 9 }}>
                  <PreviewRow label="For" value={notes || '—'} />
                  <PreviewRow label="Method" value={METHOD_LABELS[method] ?? '—'} />
                  <PreviewRow label="Branch" value={branch?.name ?? '—'} />
                  <PreviewRow label="Date paid" value={date || '—'} mono />
                  {recordedBy && <PreviewRow label="Recorded by" value={recordedBy} />}
                </div>
              </div>
              {date && !isMonthClosed(date) && (
                <p style={{ fontFamily: SANS, fontSize: 11.5, color: 'var(--dm-text-muted)', textAlign: 'center', lineHeight: 1.5, margin: '12px 0 0' }}>
                  You can change this until {formatDay(monthClosesOn(date))}, when {formatMonth(date)} closes.
                </p>
              )}
            </div>
          </div>
        </div>

        <FormSaveBar
          message={Object.keys(errors).length > 0 ? 'Please fix errors before saving' : 'Ready to save'}
          saveLabel={saveLabel}
          submitting={submitting}
          onDiscard={onBack}
          onSaveAnother={onSaveAnother && handleSubmit(onSaveAnother)}
        />
      </form>
    </>
  )
}

function PreviewRow({ label, value, mono = false }: { label: string; value: string; mono?: boolean }) {
  return (
    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 12 }}>
      <span style={{ fontFamily: SANS, fontSize: 12, color: '#9CA3AF', flexShrink: 0 }}>{label}</span>
      <span style={{ fontFamily: mono ? MONO : SANS, fontSize: 12, color: 'var(--dm-text-body)', fontWeight: mono ? 400 : 500, textAlign: 'right', overflowWrap: 'anywhere', minWidth: 0 }}>{value}</span>
    </div>
  )
}
