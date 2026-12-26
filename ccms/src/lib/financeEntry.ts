import { supabase } from './supabase'

/** Gifts and expenses are voided, corrected and logged the same way. */
export type EntryKind = 'gift' | 'expense'

export const ENTRY: Record<EntryKind, { table: 'transactions' | 'expenses'; path: string }> = {
  gift:    { table: 'transactions', path: '/donations' },
  expense: { table: 'expenses', path: '/donations/expenses' },
}

export function voidEntry(kind: EntryKind, id: string, reason: string) {
  return kind === 'gift'
    ? supabase.rpc('void_transaction', { p_transaction_id: id, p_reason: reason })
    : supabase.rpc('void_expense', { p_expense_id: id, p_reason: reason })
}

export function correctEntry(kind: EntryKind, id: string, rightAmount: number, reason: string) {
  return kind === 'gift'
    ? supabase.rpc('correct_transaction', { p_transaction_id: id, p_right_amount: rightAmount, p_reason: reason })
    : supabase.rpc('correct_expense', { p_expense_id: id, p_right_amount: rightAmount, p_reason: reason })
}
