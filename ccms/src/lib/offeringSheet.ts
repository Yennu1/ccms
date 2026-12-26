import { fetchAll } from './fetchAll'
import { MONTH_NAMES, monthIndex } from './givingMonth'
import { supabase } from './supabase'

export const SHEET_MONTHS = MONTH_NAMES.map(name => name.slice(0, 3))

export interface SheetRow {
  id: string
  name: string
  memberNumber: string
  /** January to December. null when there is no entry, so the box stays blank. */
  months: (number | null)[]
  total: number | null
}

export interface OfferingSheet {
  rows: SheetRow[]
  monthTotals: (number | null)[]
  total: number | null
  /** 0 when every amount is a whole number, so the sheet isn't full of ".00". */
  decimals: 0 | 2
}

export interface SheetFilter {
  orgId: string
  branchId: string | null
  categoryId: string
  year: number
}

interface MemberName { first_name: string; last_name: string; member_number: string | null }
interface MemberRow extends MemberName { id: string }
interface GiftRow { amount: number; credit_month: string; member_id: string; member: MemberName | null }

/** Adds in the smallest coin so 0.1 + 0.2 is 0.30. */
function add(total: number | null, amount: number): number {
  return Math.round((total ?? 0) * 100 + amount * 100) / 100
}

/**
 * Every member down the side, January to December across. Members are never
 * filtered by status or by whether they gave, and the list is checked against
 * the database's own count, so nobody can be left out without an error.
 */
export async function loadOfferingSheet({ orgId, branchId, categoryId, year }: SheetFilter): Promise<OfferingSheet> {
  let countQuery = supabase.from('members').select('id', { count: 'exact', head: true }).eq('org_id', orgId)
  if (branchId) countQuery = countQuery.eq('branch_id', branchId)

  const [members, counted, gifts] = await Promise.all([
    fetchAll((from, to) => {
      let q = supabase.from('members').select('id, first_name, last_name, member_number').eq('org_id', orgId)
      if (branchId) q = q.eq('branch_id', branchId)
      return q.order('id').range(from, to)
    }),
    countQuery,
    fetchAll((from, to) => {
      let q = supabase.from('transactions')
        .select('amount, credit_month, member_id, member:members!transactions_member_id_fkey(first_name, last_name, member_number)')
        .eq('org_id', orgId)
        .eq('category_id', categoryId)
        .eq('is_voided', false)
        .not('member_id', 'is', null)
        .gte('credit_month', `${year}-01-01`)
        .lte('credit_month', `${year}-12-31`)
      if (branchId) q = q.eq('branch_id', branchId)
      return q.order('id').range(from, to)
    }),
  ])
  const error = members.error ?? counted.error ?? gifts.error
  if (error) throw new Error(error.message)

  const rows = new Map<string, SheetRow>()
  const addRow = (id: string, member: MemberName | null) => {
    const row: SheetRow = {
      id,
      // The name is hidden from branch staff when the member belongs to another branch.
      name: member ? `${member.first_name} ${member.last_name}`.normalize('NFC').replace(/\s+/g, ' ').trim() : 'Member of another branch',
      memberNumber: member?.member_number ?? '',
      months: Array(12).fill(null),
      total: null,
    }
    rows.set(id, row)
    return row
  }

  for (const m of (members.data ?? []) as unknown as MemberRow[]) addRow(m.id, m)
  if (counted.count === null || rows.size < counted.count) {
    throw new Error(`Only ${rows.size} of ${counted.count ?? 'the'} members loaded`)
  }

  const monthTotals: (number | null)[] = Array(12).fill(null)
  let total: number | null = null
  let decimals: 0 | 2 = 0
  for (const gift of (gifts.data ?? []) as unknown as GiftRow[]) {
    // Someone from another branch who gave at this one.
    const row = rows.get(gift.member_id) ?? addRow(gift.member_id, gift.member)
    const amount = Number(gift.amount)
    const month = monthIndex(gift.credit_month)! % 12
    row.months[month] = add(row.months[month], amount)
    row.total = add(row.total, amount)
    monthTotals[month] = add(monthTotals[month], amount)
    total = add(total, amount)
    if (!Number.isInteger(amount)) decimals = 2
  }

  return {
    rows: [...rows.values()].sort((a, b) =>
      a.name.localeCompare(b.name, undefined, { sensitivity: 'base' })
      || a.memberNumber.localeCompare(b.memberNumber, undefined, { numeric: true })),
    monthTotals, total, decimals,
  }
}

/** '1,200'. Blank when there is no entry. */
export function sheetAmount(value: number | null, decimals: number): string {
  return value === null ? '' : value.toLocaleString('en-US', { minimumFractionDigits: decimals, maximumFractionDigits: decimals })
}
