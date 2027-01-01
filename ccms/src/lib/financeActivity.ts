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

function changeParts(change: FinanceChange, formatMoney: (n: number) => string) {
  const show = (value: string | null) => {
    if (value === null || value === '') return 'blank'
    if (change.field === 'amount') return formatMoney(Number(value))
    if (change.field === 'date_received' || change.field === 'expense_date') return formatDay(value)
    if (change.field === 'giving_month') return formatMonth(value)
    if (change.field === 'payment_method') return METHOD_LABELS[value] ?? value
    return value
  }
  return { field: change.field, label: FIELD_LABELS[change.field] ?? change.field, from: show(change.from), to: show(change.to) }
}

/** 'Amount: ₵600.00 to ₵500.00' */
export function describeChange(change: FinanceChange, formatMoney: (n: number) => string): string {
  const { label, from, to } = changeParts(change, formatMoney)
  return `${label}: ${from} to ${to}`
}

const ACTION_LABELS: Record<FinanceAction, string> = {
  edited: 'Edited', voided: 'Voided', corrected: 'Corrected',
  pin_locked: 'PIN locked', pin_reset: 'PIN reset', own_pin_reset: 'PIN reset',
}

/** 'was ₵1,500.00', 'payment method was Cash', 'was for December 2026' */
function wasText(change: ReturnType<typeof changeParts>): string {
  if (change.field === 'amount') return `was ${change.from}`
  if (change.field === 'giving_month') return `was for ${change.from}`
  if (change.field === 'notes') return `note was ${change.from}`
  return `${change.label.toLowerCase()} was ${change.from}`
}

/** One line of the log in pieces: what it was about, what it is now, and what it was before. */
export function readActivity(row: ActivityRow, formatMoney: (n: number) => string) {
  const action = ACTION_LABELS[row.action] ?? row.action
  const pin = (detail: string, before: string) => ({
    title: 'Finance PIN', detail, voided: false, lines: [{ now: action, isAmount: false, before }],
  })
  if (row.action === 'pin_reset') return pin(row.entry?.member ?? '', '')
  if (row.action === 'own_pin_reset') return pin('Own PIN', 'With a code sent to their email')
  if (row.action === 'pin_locked') return pin('Own PIN', 'Too many wrong tries')

  const entry = row.entry ?? {}
  const amount = entry.amount === undefined ? '' : formatMoney(Number(entry.amount))
  const isExpense = entry.kind?.startsWith('Expense') ?? false
  const title = (isExpense ? entry.category : entry.member ?? entry.kind) || entry.kind || entry.category || 'Entry'
  const kind = isExpense ? entry.kind : entry.category
  const voided = row.action === 'voided'
  const changes = (row.changes ?? []).map(change => changeParts(change, formatMoney))
  const showsAmount = voided || changes.some(change => change.field === 'amount')
  const lines = voided ? [{ now: amount, isAmount: true, before: action }]
    : changes.map((change, i) => {
      const was = wasText(change)
      return {
        now: change.to, isAmount: change.field === 'amount',
        before: i === 0 ? `${action}, ${was}` : was[0].toUpperCase() + was.slice(1),
      }
    })
  return {
    title, voided,
    detail: [kind === title ? '' : kind, showsAmount ? '' : amount].filter(Boolean).join(', '),
    lines: lines.length > 0 ? lines : [{ now: action, isAmount: false, before: '' }],
  }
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

/** 'Today', 'Yesterday' or 'Friday, 25 December 2026' */
export function formatActivityDay(value: string): string {
  const day = new Date(value).toDateString()
  const now = new Date()
  if (day === now.toDateString()) return 'Today'
  now.setDate(now.getDate() - 1)
  if (day === now.toDateString()) return 'Yesterday'
  return new Date(value).toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })
}

export function formatTime(value: string): string {
  return new Date(value).toLocaleTimeString('en-GH', { hour: 'numeric', minute: '2-digit' })
}

/** 292 to '4:52' */
export function formatCountdown(seconds: number) {
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`
}
