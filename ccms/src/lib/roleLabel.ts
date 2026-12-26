import { ROLE_LABELS } from './constants'

export function roleLabel(role: string | null | undefined): string {
  return ROLE_LABELS[role ?? ''] ?? ''
}

const FINANCE_ROLES = ['super_admin', 'admin', 'finance_officer']

export function hasFinanceAccess(role: string | null | undefined): boolean {
  return FINANCE_ROLES.includes(role ?? '')
}
