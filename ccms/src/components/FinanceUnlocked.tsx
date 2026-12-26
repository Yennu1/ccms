import { useEffect, useState } from 'react'
import { useFinancePin } from '../contexts/FinancePinContext'
import { formatCountdown } from '../lib/financeActivity'

/** Shows the time left of the 5 minutes in the top bar, with a way to end it. */
export function FinanceUnlocked({ compact }: { compact: boolean }) {
  const { unlockedUntil } = useFinancePin()
  // A new window starts a new countdown.
  return unlockedUntil ? <Countdown key={unlockedUntil} until={unlockedUntil} compact={compact} /> : null
}

function Countdown({ until, compact }: { until: number; compact: boolean }) {
  const { lock } = useFinancePin()
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 1000)
    return () => clearInterval(timer)
  }, [])

  return (
    <button
      type="button"
      onClick={lock}
      title="Lock editing and voiding now"
      style={{ display: 'flex', alignItems: 'center', gap: 6, height: 28, padding: '0 10px', borderRadius: 999, border: 'none', background: '#DCFCE7', color: '#166534', fontFamily: "'IBM Plex Sans', system-ui, sans-serif", fontWeight: 600, fontSize: 12, cursor: 'pointer', whiteSpace: 'nowrap', flexShrink: 0 }}
    >
      {!compact && 'Unlocked'}
      <span style={{ fontVariantNumeric: 'tabular-nums' }}>{formatCountdown(Math.max(0, Math.ceil((until - now) / 1000)))}</span>
      <span style={{ textDecoration: 'underline' }}>Lock</span>
    </button>
  )
}
