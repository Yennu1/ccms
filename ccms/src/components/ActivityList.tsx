import { useNavigate } from 'react-router-dom'
import { useMoney } from '../contexts/CurrencyContext'
import { describeChange, describeEntry, formatWhen } from '../lib/financeActivity'
import type { ActivityRow, FinanceAction } from '../lib/financeActivity'
import { ENTRY } from '../lib/financeEntry'
import { roleLabel } from '../lib/roleLabel'

const FONT = "'IBM Plex Sans', system-ui, sans-serif"

const ACTIONS: Record<FinanceAction, { label: string; bg: string; color: string }> = {
  edited:     { label: 'Edited',     bg: '#FEF3C7', color: '#92400E' },
  voided:     { label: 'Voided',     bg: '#FEE2E2', color: '#B91C1C' },
  corrected:  { label: 'Corrected',  bg: '#E8ECF9', color: '#3349C7' },
  pin_locked: { label: 'PIN locked', bg: '#FEE2E2', color: '#B91C1C' },
  pin_reset:  { label: 'PIN reset',  bg: '#E8ECF9', color: '#3349C7' },
  own_pin_reset: { label: 'PIN reset', bg: '#E8ECF9', color: '#3349C7' },
}

interface Props {
  rows: ActivityRow[]
  /** On an entry's own page the entry is already known, so it isn't repeated. */
  showEntry: boolean
}

export function ActivityList({ rows, showEntry }: Props) {
  const { formatMoney } = useMoney()
  const navigate = useNavigate()

  return (
    <ul style={{ listStyle: 'none', margin: 0, padding: 0 }}>
      {rows.map((row, i) => {
        const action = ACTIONS[row.action] ?? { label: row.action, bg: 'var(--dm-bg-muted)', color: 'var(--dm-text-secondary)' }
        const entry = row.action === 'pin_reset' ? row.entry?.member
          : row.action === 'own_pin_reset' ? 'Their own PIN, with a code sent to their email'
          : describeEntry(row.entry, formatMoney)
        const place = Object.values(ENTRY).find(e => e.table === row.table_name)
        const link = showEntry && row.record_id && place ? `${place.path}/${row.record_id}` : null
        return (
          <li key={row.id} style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'space-between', gap: '4px 16px', padding: '14px 20px', borderTop: i ? '0.5px solid var(--dm-border-soft)' : 'none', fontFamily: FONT, fontSize: 13, lineHeight: 1.55, color: 'var(--dm-text-body)' }}>
            <div style={{ flex: '1 1 260px', minWidth: 0, overflowWrap: 'anywhere' }}>
              <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '2px 8px' }}>
                <span style={{ padding: '2px 8px', borderRadius: 999, background: action.bg, color: action.color, fontWeight: 600, fontSize: 11 }}>{action.label}</span>
                <strong style={{ color: 'var(--dm-text-ink)' }}>{row.actor_name ?? 'Someone'}</strong>
                <span style={{ color: 'var(--dm-text-muted)', fontSize: 12 }}>{roleLabel(row.actor_role)}</span>
              </div>
              {showEntry && entry && (
                <div style={{ marginTop: 4 }}>
                  {link ? (
                    <button type="button" onClick={() => navigate(link)} style={{ background: 'none', border: 'none', padding: 0, font: 'inherit', fontWeight: 600, color: '#4F6BED', textAlign: 'left', cursor: 'pointer' }}>{entry}</button>
                  ) : entry}
                </div>
              )}
              {row.changes?.map(change => <div key={change.field}>{describeChange(change, formatMoney)}</div>)}
              {row.reason && <div style={{ color: 'var(--dm-text-secondary)' }}>Reason: {row.reason}</div>}
            </div>
            <time dateTime={row.created_at} style={{ fontSize: 12, color: 'var(--dm-text-muted)', whiteSpace: 'nowrap' }}>{formatWhen(row.created_at)}</time>
          </li>
        )
      })}
    </ul>
  )
}
