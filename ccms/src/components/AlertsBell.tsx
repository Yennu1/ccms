import { useCallback, useEffect, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { useAuth } from '../contexts/AuthContext'
import { useMoney } from '../contexts/CurrencyContext'
import { describeChange, describeEntry, formatWhen } from '../lib/financeActivity'
import type { FinanceAction, FinanceChange, FinanceEntry } from '../lib/financeActivity'
import { supabase } from '../lib/supabase'

const FONT = "'IBM Plex Sans', system-ui, sans-serif"
const CHECK_EVERY_MS = 30_000

interface Alert {
  id: string
  actor_name: string | null
  action: FinanceAction
  transaction_id: string | null
  expense_id: string | null
  entry: FinanceEntry | null
  changes: FinanceChange[] | null
  reason: string | null
  read_at: string | null
  created_at: string
}

const WHAT_HAPPENED: Record<FinanceAction, string> = {
  edited: 'edited an entry',
  voided: 'voided an entry',
  corrected: 'corrected an entry from a closed month',
  pin_locked: 'typed a wrong PIN 5 times and is locked out for 15 minutes',
  pin_reset: "reset your finance PIN. You'll make a new one the next time you need it",
  own_pin_reset: 'reset their own finance PIN with a code sent to their email',
}

export function AlertsBell() {
  const { user } = useAuth()
  const { formatMoney } = useMoney()
  const navigate = useNavigate()
  const [alerts, setAlerts] = useState<Alert[]>([])
  const [unread, setUnread] = useState(0)
  const [open, setOpen] = useState(false)
  const wrapRef = useRef<HTMLDivElement>(null)
  const bellRef = useRef<HTMLButtonElement>(null)
  const userId = user?.id

  const load = useCallback(async () => {
    if (!userId) return
    const [list, count] = await Promise.all([
      supabase.from('alerts')
        .select('id, actor_name, action, transaction_id, expense_id, entry, changes, reason, read_at, created_at')
        .order('created_at', { ascending: false })
        .limit(30),
      supabase.from('alerts').select('id', { count: 'exact', head: true }).is('read_at', null),
    ])
    if (!list.error) setAlerts((list.data ?? []) as unknown as Alert[])
    if (!count.error) setUnread(count.count ?? 0)
  }, [userId])

  useEffect(() => {
    const check = () => { if (document.visibilityState === 'visible') void load() }
    check()
    const timer = setInterval(check, CHECK_EVERY_MS)
    document.addEventListener('visibilitychange', check)
    return () => {
      clearInterval(timer)
      document.removeEventListener('visibilitychange', check)
    }
  }, [load])

  useEffect(() => {
    if (!open) return
    const onPointerDown = (e: PointerEvent) => {
      if (!wrapRef.current?.contains(e.target as Node)) setOpen(false)
    }
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return
      setOpen(false)
      bellRef.current?.focus()
    }
    document.addEventListener('pointerdown', onPointerDown)
    document.addEventListener('keydown', onKeyDown)
    return () => {
      document.removeEventListener('pointerdown', onPointerDown)
      document.removeEventListener('keydown', onKeyDown)
    }
  }, [open])

  const markRead = async (id: string | null) => {
    await supabase.rpc('mark_alerts_read', { p_alert_id: id })
    await load()
  }

  const openAlert = (alert: Alert) => {
    setOpen(false)
    if (!alert.read_at) void markRead(alert.id)
    if (alert.transaction_id) navigate(`/donations/${alert.transaction_id}`)
    else if (alert.expense_id) navigate(`/donations/expenses/${alert.expense_id}`)
  }

  return (
    <div ref={wrapRef} style={{ position: 'relative', flexShrink: 0 }}>
      <button
        ref={bellRef}
        type="button"
        className="topbar-icon-btn"
        aria-label={unread ? `Alerts, ${unread} unread` : 'Alerts'}
        aria-expanded={open}
        onClick={() => { if (!open) void load(); setOpen(!open) }}
        style={{ position: 'relative', background: 'none', border: 'none', cursor: 'pointer', padding: 4, color: '#9CA3AF', display: 'flex', alignItems: 'center', borderRadius: 6, transition: 'color 0.12s' }}
      >
        <svg width="20" height="20" viewBox="0 0 20 20" fill="none" aria-hidden="true">
          <path d="M10 2.5a5.5 5.5 0 0 0-5.5 5.5v3.5l-1.25 1.75A.75.75 0 0 0 3.87 14.5h12.26a.75.75 0 0 0 .62-1.25L15.5 11.5V8A5.5 5.5 0 0 0 10 2.5Z" stroke="currentColor" strokeWidth="1.5" strokeLinejoin="round" />
          <path d="M8 14.5a2 2 0 0 0 4 0" stroke="currentColor" strokeWidth="1.5" />
        </svg>
        {unread > 0 && (
          <span aria-hidden="true" style={{ position: 'absolute', top: -3, right: -4, minWidth: 16, height: 16, boxSizing: 'border-box', padding: '0 4px', borderRadius: 999, background: '#DC2626', color: '#fff', fontFamily: FONT, fontWeight: 700, fontSize: 10, lineHeight: '16px', textAlign: 'center' }}>
            {unread > 99 ? '99+' : unread}
          </span>
        )}
      </button>

      {open && (
        <div role="dialog" aria-label="Alerts" className="alerts-panel" style={{ background: 'var(--dm-bg-card)', border: '0.5px solid var(--dm-border)', borderRadius: 12, boxShadow: '0 12px 32px rgba(0,0,0,0.16)', zIndex: 100, overflow: 'hidden' }}>
          <style>{`
            .alerts-panel { position: absolute; top: calc(100% + 10px); right: 0; width: 360px; }
            .alert-row:hover { background: var(--dm-bg-surface) !important; }
            @media (max-width: 767px) { .alerts-panel { position: fixed; top: 58px; left: 12px; right: 12px; width: auto; } }
          `}</style>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '14px 16px', borderBottom: '0.5px solid var(--dm-border-soft)' }}>
            <span style={{ fontFamily: "'Plus Jakarta Sans', system-ui, sans-serif", fontWeight: 600, fontSize: 14, color: 'var(--dm-text-ink)' }}>Alerts</span>
            {unread > 0 && (
              <button type="button" onClick={() => void markRead(null)} style={{ background: 'none', border: 'none', padding: 0, fontFamily: FONT, fontWeight: 600, fontSize: 12.5, color: '#4F6BED', cursor: 'pointer' }}>
                Mark all read
              </button>
            )}
          </div>
          <div style={{ maxHeight: 'min(420px, 65vh)', overflowY: 'auto' }}>
            {alerts.length === 0 && (
              <p style={{ margin: 0, padding: '32px 24px', textAlign: 'center', fontFamily: FONT, fontSize: 13, lineHeight: 1.55, color: 'var(--dm-text-secondary)' }}>
                No alerts yet. You get one when someone else edits, voids or corrects an entry.
              </p>
            )}
            {alerts.map(alert => (
              <button
                key={alert.id}
                type="button"
                className="alert-row"
                onClick={() => openAlert(alert)}
                style={{ display: 'block', width: '100%', textAlign: 'left', padding: '12px 16px', border: 'none', borderBottom: '0.5px solid var(--dm-border-soft)', background: alert.read_at ? 'none' : 'rgba(79, 107, 237, 0.08)', fontFamily: FONT, fontSize: 13, lineHeight: 1.5, color: 'var(--dm-text-body)', cursor: 'pointer' }}
              >
                <div><strong style={{ color: 'var(--dm-text-ink)' }}>{alert.actor_name ?? 'Someone'}</strong> {WHAT_HAPPENED[alert.action]}</div>
                {alert.entry && <div>{describeEntry(alert.entry, formatMoney)}</div>}
                {alert.changes?.map(change => <div key={change.field} style={{ color: 'var(--dm-text-secondary)' }}>{describeChange(change, formatMoney)}</div>)}
                {alert.reason && <div style={{ color: 'var(--dm-text-secondary)' }}>Reason: {alert.reason}</div>}
                <div style={{ fontSize: 11.5, color: 'var(--dm-text-muted)', marginTop: 3 }}>{formatWhen(alert.created_at)}</div>
              </button>
            ))}
          </div>
        </div>
      )}
    </div>
  )
}
