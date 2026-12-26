import { formatMonth } from './givingMonth'

export type FinanceAction = 'edited' | 'voided' | 'corrected' | 'pin_locked' | 'pin_reset' | 'own_pin_reset'

export interface FinanceEntry { kind?: string; member?: string; category?: string | null; amount?: number }
export interface FinanceChange { field: string; from: string | null; to: string | null }

export const ACTIVITY_COLUMNS = 'id, actor_name, actor_role, action, table_name, record_id, reason, entry, changes, created_at'

export interface ActivityRow {
  id: string
  actor_name: string | null
  actor_role: string | null
  action: FinanceAction
  table_name: string
  record_id: string | null
  reason: string | null
  entry: FinanceEntry | null
  changes: FinanceChange[] | null
  created_at: string
}

const FIELD_LABELS: Record<string, string> = {
  amount: 'Amount', member: 'Member', category: 'Category', branch: 'Branch',
  date_received: 'Date received', expense_date: 'Date', giving_month: 'Giving is for', month_reason: 'Reason for the month',
  payment_method: 'Payment method', event: 'Event', reference: 'Reference', notes: 'Notes',
}

const METHOD_LABELS: Record<string, string> = {
  cash: 'Cash', momo: 'Mobile Money', bank_transfer: 'Bank Transfer', cheque: 'Cheque',
}

function formatDay(value: string) {
  return new Date(value + 'T00:00:00').toLocaleDateString('en-GH', { day: '2-digit', month: 'short', year: 'numeric' })
}

/** 'Amount: ₵600.00 to ₵500.00' */
export function describeChange(change: FinanceChange, formatMoney: (n: number) => string): string {
  const show = (value: string | null) => {
    if (value === null || value === '') return 'blank'
    if (change.field === 'amount') return formatMoney(Number(value))
    if (change.field === 'date_received' || change.field === 'expense_date') return formatDay(value)
    if (change.field === 'giving_month') return formatMonth(value)
    if (change.field === 'payment_method') return METHOD_LABELS[value] ?? value
    return value
  }
  return `${FIELD_LABELS[change.field] ?? change.field}: ${show(change.from)} to ${show(change.to)}`
}

/** 'Akosua Boateng, Tithe, ₵600.00' or 'Expense, Utilities, ₵350.00' */
export function describeEntry(entry: FinanceEntry | null, formatMoney: (n: number) => string): string {
  if (!entry) return ''
  return [entry.kind, entry.member, entry.category, entry.amount === undefined ? null : formatMoney(Number(entry.amount))]
    .filter(Boolean).join(', ')
}

export function formatWhen(value: string): string {
  return new Date(value).toLocaleString('en-GH', {
    day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit',
  })
}

/** 292 to '4:52' */
export function formatCountdown(seconds: number) {
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`
}
