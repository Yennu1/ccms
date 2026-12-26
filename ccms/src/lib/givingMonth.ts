import { z } from 'zod'

/** How many months ahead of the received month a gift can be for. */
export const MAX_MONTHS_AHEAD = 12

export const MONTH_NAMES = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December',
]

/** '2026-11-14' or '2026-11' to a running month number, so months can be compared. */
export function monthIndex(date: string | null | undefined): number | null {
  const match = /^(\d{4})-(\d{2})/.exec(date ?? '')
  return match ? Number(match[1]) * 12 + Number(match[2]) - 1 : null
}

/** Running month number to '2026-11-01', the way credit_month is stored. */
export function monthValue(index: number): string {
  return `${Math.floor(index / 12)}-${String((index % 12) + 1).padStart(2, '0')}-01`
}

/** 'December 2026' */
export function formatMonth(date: string | null | undefined): string {
  const index = monthIndex(date)
  return index === null ? '—' : `${MONTH_NAMES[index % 12]} ${Math.floor(index / 12)}`
}

/** How many days a month stays open after it ends. The database holds the same rule. */
export const DAYS_TO_CLOSE = 7

/** The last day gifts received in this month can still be added, edited or voided. */
export function monthClosesOn(date: string): Date {
  const index = monthIndex(date)!
  return new Date(Math.floor(index / 12), (index % 12) + 1, DAYS_TO_CLOSE)
}

export function isMonthClosed(date: string | null | undefined): boolean {
  if (!date || monthIndex(date) === null) return false
  const now = new Date()
  return new Date(now.getFullYear(), now.getMonth(), now.getDate()) > monthClosesOn(date)
}

/** '14 Nov 2026' */
export function formatDay(date: string | Date): string {
  const day = typeof date === 'string' ? new Date(date + 'T00:00:00') : date
  return day.toLocaleDateString('en-GH', { day: '2-digit', month: 'short', year: 'numeric' })
}

/** What to say when someone picks a date in a closed month. */
export function closedMonthMessage(date: string): string {
  const now = new Date()
  const open = now.getFullYear() * 12 + now.getMonth() - (now.getDate() <= DAYS_TO_CLOSE ? 1 : 0)
  return `${formatMonth(date)} closed on ${formatDay(monthClosesOn(date))}. The earliest date you can use is ${formatDay(monthValue(open))}.`
}

/** True when a gift is for a different month from the one it was received in. */
export function isForAnotherMonth(tx: { transaction_date: string; credit_month: string }): boolean {
  return monthIndex(tx.credit_month) !== monthIndex(tx.transaction_date)
}

export const givingMonthFields = {
  other_month:  z.boolean(),
  credit_month: z.string().optional(),
  credit_note:  z.string().optional(),
}

interface GivingMonthValues {
  transaction_date: string
  other_month: boolean
  credit_month?: string
  credit_note?: string
}

export function checkGivingMonth(data: GivingMonthValues, ctx: z.RefinementCtx) {
  const fail = (path: string, message: string) =>
    ctx.addIssue({ code: z.ZodIssueCode.custom, message, path: [path] })

  if (isMonthClosed(data.transaction_date)) fail('transaction_date', closedMonthMessage(data.transaction_date))
  if (!data.other_month) return
  const received = monthIndex(data.transaction_date)
  const month = monthIndex(data.credit_month)

  if (month === null) {
    fail('credit_month', 'Please choose a month')
  } else if (received !== null && month < received) {
    fail('credit_month', "This can't be before the month it was received")
  } else if (received !== null && month > received + MAX_MONTHS_AHEAD) {
    fail('credit_month', `This can be at most ${MAX_MONTHS_AHEAD} months ahead`)
  }
  if (!data.credit_note?.trim()) fail('credit_note', 'Please give a reason')
}

/** The two columns to save. With the toggle off, the gift is for the month it was received. */
export function givingMonthColumns(data: GivingMonthValues) {
  return {
    credit_month: data.other_month && data.credit_month
      ? data.credit_month
      : `${data.transaction_date.slice(0, 7)}-01`,
    credit_note: data.other_month ? data.credit_note?.trim() || null : null,
  }
}
