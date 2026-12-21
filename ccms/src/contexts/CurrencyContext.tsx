import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react'
import type { ReactNode } from 'react'
import { supabase } from '../lib/supabase'
import { useAuth } from './AuthContext'
import { DEFAULT_CURRENCY, createMoneyFormatter, currencyFlag } from '../lib/currency'

interface OrgCurrency {
  /** organisations.base_currency: what the church records and sees amounts in. */
  baseCurrency: string
  country: string | null
  /** False until the organisations.base_currency column exists. */
  canSetCurrency: boolean
}

interface CurrencyContextValue extends OrgCurrency {
  refreshCurrency: () => Promise<void>
}

const CurrencyContext = createContext<CurrencyContextValue>({
  baseCurrency: DEFAULT_CURRENCY,
  country: null,
  canSetCurrency: false,
  refreshCurrency: async () => {},
})

const UNDEFINED_COLUMN = '42703'

/** Returns null when the currency couldn't be loaded. */
async function fetchOrgCurrency(orgId: string): Promise<OrgCurrency | null> {
  const { data, error } = await supabase
    .from('organisations').select('country, base_currency').eq('id', orgId).single()
  if (error?.code === UNDEFINED_COLUMN) {
    // Deployed before the base_currency migration: every church is still on GHS.
    return { baseCurrency: DEFAULT_CURRENCY, country: null, canSetCurrency: false }
  }
  if (error) {
    console.error('Could not load church currency:', error)
    return null
  }
  return { baseCurrency: data.base_currency, country: data.country, canSetCurrency: true }
}

/**
 * Holds back the app until the church's currency is known. Guessing would show
 * amounts under the wrong symbol.
 */
export function CurrencyProvider({ children }: { children: ReactNode }) {
  const { user } = useAuth()
  const orgId = user?.org_id
  const [org, setOrg] = useState<OrgCurrency | null>(null)
  const [failed, setFailed] = useState(false)

  const refreshCurrency = useCallback(async () => {
    if (!orgId) return
    const next = await fetchOrgCurrency(orgId)
    if (next) setOrg(next)
    setFailed(!next)
  }, [orgId])

  useEffect(() => {
    if (!orgId) return
    let cancelled = false
    fetchOrgCurrency(orgId).then(next => {
      if (cancelled) return
      setOrg(next)
      setFailed(!next)
    })
    return () => { cancelled = true }
  }, [orgId])

  const value = useMemo(() => org && { ...org, refreshCurrency }, [org, refreshCurrency])

  if (!value) {
    return (
      <div style={{
        display: 'flex', flexDirection: 'column', gap: 14, height: '100vh',
        alignItems: 'center', justifyContent: 'center', background: 'var(--dm-bg-page)',
        fontFamily: "'IBM Plex Sans', system-ui, sans-serif", fontSize: 13, color: 'var(--dm-text-secondary)',
      }}>
        {failed ? (
          <>
            <span>We couldn't load your church's settings. Check your connection and try again.</span>
            <button onClick={refreshCurrency} style={{
              height: 38, padding: '0 20px', borderRadius: 8, border: 'none', background: '#4F6BED',
              color: '#fff', fontFamily: 'inherit', fontWeight: 500, fontSize: 13, cursor: 'pointer',
            }}>
              Try again
            </button>
          </>
        ) : 'Loading…'}
      </div>
    )
  }

  return <CurrencyContext.Provider value={value}>{children}</CurrencyContext.Provider>
}

export const useCurrency = () => useContext(CurrencyContext)

/** Money in the church's currency. Use this for every amount shown or entered. */
export function useMoney() {
  const { baseCurrency, country } = useCurrency()

  return useMemo(() => {
    const { currency, format } = createMoneyFormatter(baseCurrency, country)

    return {
      currencyCode: currency.code,
      currencySymbol: currency.symbol,
      /** flag-icons code, for `fi fis fi-${currencyFlagCode}`. */
      currencyFlagCode: currencyFlag(currency.code, country),
      /** Smallest amount that can be entered: 0.01, or 1 for e.g. CFA francs. */
      amountStep: 10 ** -currency.decimals,
      /** ₵1,234.50 */
      formatMoney: (n: number) => format(Number(n)),
      /** ₵1,235 */
      formatMoneyWhole: (n: number) => format(Number(n), { maxDecimals: 0 }),
      /** ₵1,234 or ₵1,234.5: decimals only when there are any */
      formatMoneyShort: (n: number) => format(Number(n), { minDecimals: 0 }),
      /** ₵5K, for chart axes */
      formatMoneyAxis: (n: number) => format(Number(n), { compact: true }),
      /** Left padding for an input with the symbol printed inside it. */
      symbolInset: (symbolFontSize: number) => Math.ceil(18 + currency.symbol.length * symbolFontSize * 0.62),
      /** jsPDF's built-in fonts lack most currency symbols and narrow spaces. */
      toPdfText: (text: string) => text
        .split(currency.symbol)
        .join(/^[A-Za-z$ ]+$/.test(currency.symbol) ? currency.symbol : `${currency.code} `)
        .replace(/[\u00A0\u202F]/g, ' '),
    }
  }, [baseCurrency, country])
}
