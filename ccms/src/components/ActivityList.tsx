import { useNavigate } from 'react-router-dom'
import { useMoney } from '../contexts/CurrencyContext'
import { formatActivityDay, formatTime, formatWhen, readActivity } from '../lib/financeActivity'
import type { ActivityRow } from '../lib/financeActivity'
import { ENTRY } from '../lib/financeEntry'
import { roleLabel } from '../lib/roleLabel'

const FONT = "'IBM Plex Sans', system-ui, sans-serif"
const ink = 'var(--dm-text-ink)'
const quiet = 'var(--dm-text-secondary)'
const voidRed = 'var(--badge-deceased-fg)'

const small: React.CSSProperties = { fontSize: 11.5, lineHeight: '17px', color: quiet }

type Parts = ReturnType<typeof readActivity>

/** What it is now, big. What was done and what it was before, small underneath. A voided amount is crossed out. */
function Change({ parts }: { parts: Parts }) {
  return (
    <>
      {parts.lines.map((line, i) => (
        <div key={i} style={{ marginTop: i ? 8 : 0 }}>
          <div style={{
            fontWeight: line.isAmount ? 700 : 600, fontSize: line.isAmount ? 20 : line.now.length > 40 ? 13 : 16, lineHeight: '24px', letterSpacing: line.isAmount ? '-0.01em' : undefined,
            fontVariantNumeric: 'tabular-nums', color: parts.voided ? quiet : ink,
            textDecoration: parts.voided ? 'line-through' : undefined, textDecorationThickness: 1,
          }}>{line.now}</div>
          {line.before && <div style={{ ...small, ...(parts.voided && { color: voidRed, fontWeight: 600 }) }}>{line.before}</div>}
        </div>
      ))}
    </>
  )
}

function byDay(rows: ActivityRow[]) {
  const days: { day: string; rows: ActivityRow[] }[] = []
  for (const row of rows) {
    const day = formatActivityDay(row.created_at)
    const last = days[days.length - 1]
    if (last?.day === day) last.rows.push(row)
    else days.push({ day, rows: [row] })
  }
  return days
}

function linkTo(row: ActivityRow) {
  const place = Object.values(ENTRY).find(entry => entry.table === row.table_name)
  return row.record_id && place ? `${place.path}/${row.record_id}` : null
}

/** Who or what the entry is for. It is a button, so the row can be opened from the keyboard too. */
function Title({ title, onOpen }: { title: string; onOpen?: () => void }) {
  const look: React.CSSProperties = { fontFamily: FONT, fontWeight: 700, fontSize: 16, lineHeight: '24px', color: ink, textAlign: 'left' }
  if (!onOpen) return <div style={look}>{title}</div>
  return <button type="button" onClick={e => { e.stopPropagation(); onOpen() }} style={{ ...look, display: 'block', padding: 0, border: 'none', background: 'none', cursor: 'pointer', overflowWrap: 'anywhere' }}>{title}</button>
}

/** The whole log as a table, one band per day. */
export function ActivityTable({ rows }: { rows: ActivityRow[] }) {
  const { formatMoney } = useMoney()
  const navigate = useNavigate()
  const th: React.CSSProperties = { padding: '10px 20px', fontWeight: 500, fontSize: 11, color: 'var(--dm-text-muted)', textAlign: 'left' }
  const td: React.CSSProperties = { padding: '16px 20px', verticalAlign: 'top', overflowWrap: 'anywhere' }

  return (
    <table style={{ width: '100%', borderCollapse: 'collapse', tableLayout: 'fixed', fontFamily: FONT, fontSize: 13, lineHeight: '24px', color: 'var(--dm-text-body)' }}>
      <thead>
        <tr>
          <th style={{ ...th, width: '25%' }}>Entry</th>
          <th style={{ ...th, width: '27%' }}>What changed</th>
          <th style={th}>Reason</th>
          <th style={{ ...th, width: 176 }}>Done by</th>
          <th style={{ ...th, width: 84, paddingLeft: 0 }}>Time</th>
        </tr>
      </thead>
      {byDay(rows).map(({ day, rows: list }) => (
        <tbody key={day}>
          <tr>
            <th colSpan={5} scope="rowgroup" style={{ padding: '12px 20px', textAlign: 'left', fontWeight: 600, fontSize: 14, lineHeight: '20px', color: ink, background: 'var(--dm-bg-subtle)', borderTop: '0.5px solid var(--dm-border)', borderBottom: '0.5px solid var(--dm-border)' }}>{day}</th>
          </tr>
          {list.map((row, i) => {
            const parts = readActivity(row, formatMoney)
            const link = linkTo(row)
            return (
              <tr key={row.id} className={link ? 'activity-row' : undefined} onClick={link ? () => navigate(link) : undefined} style={{ borderTop: i ? '0.5px solid var(--dm-border-soft)' : undefined, cursor: link ? 'pointer' : undefined }}>
                <td style={td}>
                  <Title title={parts.title} onOpen={link ? () => navigate(link) : undefined} />
                  {parts.detail && <div style={small}>{parts.detail}</div>}
                </td>
                <td style={td}><Change parts={parts} /></td>
                <td style={td}><div style={{ padding: '2px 0', lineHeight: '20px' }}>{row.reason ?? ''}</div></td>
                <td style={td}>
                  {row.actor_name ?? 'Someone'}
                  <div style={small}>{roleLabel(row.actor_role)}</div>
                </td>
                <td style={{ ...td, ...small, lineHeight: '24px', paddingLeft: 0, whiteSpace: 'nowrap', fontVariantNumeric: 'tabular-nums' }}><time dateTime={row.created_at}>{formatTime(row.created_at)}</time></td>
              </tr>
            )
          })}
        </tbody>
      ))}
    </table>
  )
}

interface ListProps {
  rows: ActivityRow[]
  /** On an entry's own page the entry is already known, so it isn't repeated. */
  showEntry: boolean
}

/** The same log stacked, for a phone and for the history on one entry's own page. */
export function ActivityList({ rows, showEntry }: ListProps) {
  const { formatMoney } = useMoney()
  const navigate = useNavigate()

  const item = (row: ActivityRow) => {
    const parts = readActivity(row, formatMoney)
    const link = showEntry ? linkTo(row) : null
    const who = [row.actor_name ?? 'Someone', roleLabel(row.actor_role)].filter(Boolean).join(', ')
    return (
      <li key={row.id} onClick={link ? () => navigate(link) : undefined} style={{ padding: showEntry ? '14px 16px' : '14px 20px', borderTop: '0.5px solid var(--dm-border-soft)', cursor: link ? 'pointer' : undefined, overflowWrap: 'anywhere' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', gap: 16 }}>
          {showEntry && (
            <div style={{ flex: '1 1 0', minWidth: 0 }}>
              <Title title={parts.title} onOpen={link ? () => navigate(link) : undefined} />
              {parts.detail && <div style={small}>{parts.detail}</div>}
            </div>
          )}
          <div style={{ maxWidth: showEntry ? '64%' : undefined, textAlign: showEntry ? 'right' : undefined }}><Change parts={parts} /></div>
        </div>
        {row.reason && <div style={{ marginTop: 6 }}>{row.reason}</div>}
        <div style={{ ...small, marginTop: 6, display: 'flex', justifyContent: 'space-between', gap: 12 }}>
          <span>{who}</span>
          <time dateTime={row.created_at} style={{ flexShrink: 0 }}>{showEntry ? formatTime(row.created_at) : formatWhen(row.created_at)}</time>
        </div>
      </li>
    )
  }

  const list: React.CSSProperties = { listStyle: 'none', margin: 0, padding: 0, fontFamily: FONT, fontSize: 13, lineHeight: 1.45, color: 'var(--dm-text-body)' }
  if (!showEntry) return <ul style={list}>{rows.map(item)}</ul>
  return (
    <>
      {byDay(rows).map(({ day, rows: some }, i) => (
        <section key={day}>
          <h2 style={{ margin: 0, padding: '11px 16px', fontFamily: FONT, fontWeight: 600, fontSize: 14, color: ink, background: 'var(--dm-bg-subtle)', borderTop: i ? '0.5px solid var(--dm-border)' : undefined }}>{day}</h2>
          <ul style={list}>{some.map(item)}</ul>
        </section>
      ))}
    </>
  )
}
