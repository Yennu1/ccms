import { useCallback, useEffect, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { ActivityList } from '../../components/ActivityList'
import { useAuth } from '../../contexts/AuthContext'
import { ACTIVITY_COLUMNS } from '../../lib/financeActivity'
import type { ActivityRow, FinanceAction } from '../../lib/financeActivity'
import { supabase } from '../../lib/supabase'

const FONT = "'IBM Plex Sans', system-ui, sans-serif"
const PAGE = 25

const FILTERS: { label: string; action: FinanceAction | null }[] = [
  { label: 'All', action: null },
  { label: 'Edited', action: 'edited' },
  { label: 'Voided', action: 'voided' },
  { label: 'Corrected', action: 'corrected' },
]

export function ActivityPage() {
  const { user } = useAuth()
  const navigate = useNavigate()
  const [filter, setFilter] = useState<FinanceAction | null>(null)
  const [rows, setRows] = useState<ActivityRow[]>([])
  const [hasMore, setHasMore] = useState(false)
  const [status, setStatus] = useState<'loading' | 'ready' | 'failed'>('loading')
  const latest = useRef(0)
  const orgId = user?.org_id

  const load = useCallback(async (action: FinanceAction | null, from: number) => {
    if (!orgId) return
    const request = ++latest.current
    let query = supabase.from('audit_logs').select(ACTIVITY_COLUMNS).eq('org_id', orgId)
    if (action) query = query.eq('action', action)
    // One extra row tells us whether there is more to show.
    const { data, error } = await query
      .order('created_at', { ascending: false }).order('id').range(from, from + PAGE)
    if (request !== latest.current) return
    if (error) { setStatus('failed'); return }
    const page = (data ?? []) as unknown as ActivityRow[]
    setHasMore(page.length > PAGE)
    setRows(before => [...(from ? before : []), ...page.slice(0, PAGE)])
    setStatus('ready')
  }, [orgId])

  useEffect(() => { void load(filter, 0) }, [load, filter])

  const message: React.CSSProperties = { padding: '48px 20px', textAlign: 'center', fontFamily: FONT, fontSize: 13, color: 'var(--dm-text-secondary)' }

  return (
    <>
      <div style={{ marginBottom: 20 }}>
        <h1 style={{ margin: 0, fontFamily: "'Plus Jakarta Sans', system-ui, sans-serif", fontWeight: 700, fontSize: 22, letterSpacing: '-0.015em', color: 'var(--dm-text-ink)' }}>Finance</h1>
        <div style={{ marginTop: 4, fontFamily: FONT, fontSize: 13, color: 'var(--dm-text-secondary)' }}>Who changed giving and expenses. Nobody can change this list.</div>
      </div>

      <div style={{ display: 'flex', gap: 4, borderBottom: '0.5px solid var(--dm-border)', marginBottom: 20, overflowX: 'auto' }}>
        {[
          { label: 'Transactions', path: '/donations' },
          { label: 'Pledges', path: '/donations/pledges' },
          { label: 'Expenses', path: '/donations/expenses' },
          { label: 'Activity', path: null },
        ].map(tab => (
          <button
            key={tab.label}
            type="button"
            aria-current={tab.path ? undefined : 'page'}
            onClick={() => { if (tab.path) navigate(tab.path) }}
            style={{ padding: '10px 14px', border: 'none', borderBottom: `2px solid ${tab.path ? 'transparent' : '#4F6BED'}`, background: 'none', fontFamily: FONT, fontWeight: 600, fontSize: 13, color: tab.path ? '#6B7280' : '#4F6BED', cursor: 'pointer' }}
          >
            {tab.label}
          </button>
        ))}
      </div>

      <div role="group" aria-label="Show" style={{ display: 'flex', gap: 8, marginBottom: 16 }}>
        {FILTERS.map(f => {
          const on = f.action === filter
          return (
            <button
              key={f.label}
              type="button"
              aria-pressed={on}
              onClick={() => { if (!on) { setStatus('loading'); setFilter(f.action) } }}
              style={{ height: 32, padding: '0 14px', borderRadius: 999, fontFamily: FONT, fontWeight: 600, fontSize: 12.5, cursor: 'pointer', border: `0.5px solid ${on ? '#4F6BED' : 'var(--dm-border)'}`, background: on ? '#4F6BED' : 'var(--dm-bg-card)', color: on ? '#fff' : 'var(--dm-text-body)' }}
            >
              {f.label}
            </button>
          )
        })}
      </div>

      <div style={{ background: 'var(--dm-bg-card)', border: '0.5px solid var(--dm-border)', borderRadius: 12, overflow: 'hidden' }}>
        {status === 'loading' ? <div style={message}>Loading…</div>
          : status === 'failed' ? (
            <div role="alert" style={message}>
              Couldn't load the activity.{' '}
              <button type="button" onClick={() => { setStatus('loading'); void load(filter, 0) }} style={{ background: 'none', border: 'none', padding: 0, font: 'inherit', fontWeight: 600, color: '#4F6BED', cursor: 'pointer' }}>Try again</button>
            </div>
          )
          : rows.length === 0 ? <div style={message}>Nothing here yet. Edits, voids and corrections show up as they happen.</div>
          : <ActivityList rows={rows} showEntry />}
      </div>

      {status === 'ready' && hasMore && (
        <div style={{ textAlign: 'center', marginTop: 16 }}>
          <button type="button" onClick={() => void load(filter, rows.length)} style={{ height: 36, padding: '0 18px', borderRadius: 8, border: '0.5px solid var(--dm-border)', background: 'var(--dm-bg-card)', fontFamily: FONT, fontWeight: 600, fontSize: 13, color: 'var(--dm-text-body)', cursor: 'pointer' }}>
            Show more
          </button>
        </div>
      )}
    </>
  )
}
