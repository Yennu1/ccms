import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react'
import type { ReactNode } from 'react'
import { FinancePinDialog } from '../components/FinancePinDialog'
import type { PinDialogMode } from '../components/FinancePinDialog'
import { hasFinanceAccess } from '../lib/roleLabel'
import { supabase } from '../lib/supabase'
import { useAuth } from './AuthContext'

/** What the database sends when an edit or void needs the PIN. */
const PIN_NEEDED = 'CCPIN'

export interface PinState {
  has_pin: boolean
  unlocked_seconds: number
  locked_seconds: number
  /** True for a church's only super admin, who can reset a forgotten PIN by email. */
  email_reset?: boolean
  ok?: boolean
  tries_left?: number
  code_expired?: boolean
}

interface ActionError { code?: string; message: string }
type ActionResult = { cancelled: true } | { cancelled: false; error: ActionError | null }

interface FinancePinValue {
  /** When the 5 minutes ends, in this device's time. 0 when locked. */
  unlockedUntil: number
  /** Asks for the PIN if needed. False when the person backs out. */
  ensurePin: () => Promise<boolean>
  /** Runs an edit or void, asking for the PIN first, or again if the 5 minutes ran out. */
  runWithPin: (action: () => PromiseLike<{ error: ActionError | null }>) => Promise<ActionResult>
  changePin: () => Promise<boolean>
  lock: () => void
}

const FinancePinContext = createContext<FinancePinValue | null>(null)

export function FinancePinProvider({ children }: { children: ReactNode }) {
  const { user } = useAuth()
  const [unlockedUntil, setUnlockedUntil] = useState(0)
  const [dialog, setDialog] = useState<{ mode: PinDialogMode; lockedSeconds: number; emailReset: boolean } | null>(null)
  const answer = useRef<((ok: boolean) => void) | null>(null)
  const canUse = hasFinanceAccess(user?.role)

  const applyState = useCallback((state: PinState) => {
    setUnlockedUntil(state.unlocked_seconds > 0 ? Date.now() + state.unlocked_seconds * 1000 : 0)
  }, [])

  // After a page refresh, pick up a window that is still open.
  useEffect(() => {
    if (!canUse) return
    let cancelled = false
    supabase.rpc('finance_pin_state').then(({ data }) => {
      if (!cancelled && data) applyState(data as PinState)
    })
    return () => { cancelled = true }
  }, [canUse, user?.id, applyState])

  useEffect(() => {
    if (!unlockedUntil) return
    const timer = setTimeout(() => setUnlockedUntil(0), Math.max(0, unlockedUntil - Date.now()))
    return () => clearTimeout(timer)
  }, [unlockedUntil])

  const ask = useCallback((mode: PinDialogMode, state: PinState | null) => new Promise<boolean>(resolve => {
    answer.current?.(false)
    answer.current = resolve
    setDialog({ mode, lockedSeconds: state?.locked_seconds ?? 0, emailReset: state?.email_reset ?? false })
  }), [])

  const closeDialog = useCallback((state: PinState | null) => {
    if (state) applyState(state)
    setDialog(null)
    answer.current?.(!!state)
    answer.current = null
  }, [applyState])

  const askIfNeeded = useCallback(async () => {
    const { data, error } = await supabase.rpc('finance_pin_state')
    // If this check fails, still ask. The database has the final say anyway.
    const state: PinState = error ? { has_pin: true, unlocked_seconds: 0, locked_seconds: 0 } : data
    if (state.unlocked_seconds > 0) {
      applyState(state)
      return true
    }
    return ask(state.has_pin ? 'enter' : 'create', state)
  }, [applyState, ask])

  const value = useMemo<FinancePinValue>(() => {
    const ensurePin = async () => unlockedUntil > Date.now() || askIfNeeded()
    return {
      unlockedUntil,
      ensurePin,
      runWithPin: async action => {
        if (!(await ensurePin())) return { cancelled: true }
        let { error } = await action()
        if (error?.code === PIN_NEEDED) {
          setUnlockedUntil(0)
          if (!(await askIfNeeded())) return { cancelled: true }
          error = (await action()).error
        }
        return { cancelled: false, error }
      },
      changePin: async () => {
        const { data } = await supabase.rpc('finance_pin_state')
        const state = data as PinState | null
        return ask(state && !state.has_pin ? 'create' : 'change', state)
      },
      lock: () => {
        setUnlockedUntil(0)
        void supabase.rpc('lock_finance').then(() => {})
      },
    }
  }, [unlockedUntil, askIfNeeded, ask])

  return (
    <FinancePinContext.Provider value={value}>
      {children}
      {dialog && <FinancePinDialog {...dialog} onClose={closeDialog} />}
    </FinancePinContext.Provider>
  )
}

// eslint-disable-next-line react-refresh/only-export-components
export function useFinancePin(): FinancePinValue {
  const value = useContext(FinancePinContext)
  if (!value) throw new Error('useFinancePin must be used inside FinancePinProvider')
  return value
}
