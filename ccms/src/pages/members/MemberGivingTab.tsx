import { useState } from 'react'
import { ExportModal } from '../../components/ExportModal'
import { useMoney } from '../../contexts/CurrencyContext'
import { useSidebar } from '../../contexts/SidebarContext'
import { accounting } from '../../lib/lockedExcel'
import { MONTH_NAMES, formatDay, formatMonth, isForAnotherMonth, monthIndex, monthValue } from '../../lib/givingMonth'

const FONT = "'IBM Plex Sans', system-ui, sans-serif"
const HEADING = "'Plus Jakarta Sans', system-ui, sans-serif"

export interface MemberGift {
  id: string
  amount: number
  transaction_date: string
  credit_month: string
  created_at: string
  /** Set on a correction, which can be negative. */
  corrects_id: string | null
  transaction_categories: { name: string } | null
}

interface Props {
  gifts: MemberGift[] | null
  failed: boolean
  onRetry: () => void
  memberName: string
  memberNumber: string | null
}

const categoryOf = (gift: MemberGift) => gift.transaction_categories?.name ?? 'Uncategorised'
const sum = (gifts: MemberGift[]) => gifts.reduce((total, g) => total + Number(g.amount), 0)

/** The Reports colours: deep to light indigo, then grey. Biggest category first. */
function categoryColor(i: number, n: number) {
  if (n <= 1) return '#4F6BED'
  const mix = (a: number[], b: number[], t: number) => `rgb(${a.map((v, k) => Math.round(v + (b[k] - v) * t)).join(', ')})`
  const t = i / (n - 1)
  return t <= 0.6 ? mix([38, 33, 92], [175, 169, 236], t / 0.6) : mix([63, 63, 70], [156, 163, 175], (t - 0.6) / 0.4)
}

/** Round steps for the axis, e.g. 0, 200, 400, 600. */
function axisSteps(highest: number) {
  const top = highest || 400
  const rough = top / 4
  const power = 10 ** Math.floor(Math.log10(rough))
  const step = [1, 2, 2.5, 5, 10].find(k => k * power >= rough)! * power
  const count = Math.max(1, Math.ceil(top / step))
  return Array.from({ length: count + 1 }, (_, i) => i * step)
}

export function MemberGivingTab({ gifts, failed, onRetry, memberName, memberNumber }: Props) {
  const { formatMoney, formatMoneyAxis } = useMoney()
  const { isMobile } = useSidebar()
  const today = new Date()
  const thisMonth = today.getFullYear() * 12 + today.getMonth()
  const [year, setYear] = useState(today.getFullYear())
  const [active, setActive] = useState<number | null>(null)
  const [showTable, setShowTable] = useState(false)
  const [exporting, setExporting] = useState(false)

  const card: React.CSSProperties = {
    background: 'var(--dm-bg-card)', border: '0.5px solid var(--dm-border)', borderRadius: 12, padding: 20,
  }
  const cardTitle: React.CSSProperties = {
    margin: 0, fontFamily: HEADING, fontWeight: 600, fontSize: 14, color: 'var(--dm-text-ink)',
  }
  const muted: React.CSSProperties = { fontFamily: FONT, fontSize: 12, color: 'var(--dm-text-secondary)' }
  const link: React.CSSProperties = {
    background: 'none', border: 'none', padding: 0, fontFamily: FONT, fontWeight: 600, fontSize: 13, color: '#4F6BED', cursor: 'pointer',
  }

  if (failed) {
    return (
      <div role="alert" style={{ ...muted, fontSize: 13, padding: '40px 0', textAlign: 'center' }}>
        Couldn't load the giving. <button type="button" onClick={onRetry} style={link}>Try again</button>
      </div>
    )
  }
  if (!gifts) {
    return <div style={{ ...muted, fontSize: 13, padding: '40px 0', textAlign: 'center' }}>Loading giving…</div>
  }

  const monthFor = (g: MemberGift) => monthIndex(g.credit_month)!
  const monthReceived = (g: MemberGift) => monthIndex(g.transaction_date)!

  // Every year with giving, and always the current one. Newest first.
  const giftYears = gifts.flatMap(g => [Math.floor(monthFor(g) / 12), Math.floor(monthReceived(g) / 12)])
  const firstYear = Math.min(today.getFullYear(), ...giftYears)
  const lastYear = Math.max(today.getFullYear(), ...giftYears)
  const years = Array.from({ length: lastYear - firstYear + 1 }, (_, i) => lastYear - i)

  const inYear = gifts.filter(g => Math.floor(monthFor(g) / 12) === year)
  const total = sum(inYear)
  const lastGift = gifts.find(g => !g.corrects_id) ?? null

  const categories = [...new Set(inYear.map(categoryOf))]
    .map(name => ({ name, total: sum(inYear.filter(g => categoryOf(g) === name)) }))
    .sort((a, b) => b.total - a.total)
    .map((c, i, all) => ({ ...c, color: categoryColor(i, all.length) }))

  const months = MONTH_NAMES.map((name, i) => {
    const index = year * 12 + i
    const own = inYear.filter(g => monthFor(g) === index)
    return {
      name, index,
      label: formatMonth(monthValue(index)),
      isFuture: index > thisMonth,
      total: sum(own),
      received: sum(gifts.filter(g => monthReceived(g) === index)),
      parts: categories
        .map(c => ({ ...c, total: sum(own.filter(g => categoryOf(g) === c.name)) }))
        .filter(c => c.total !== 0),
      paidEarly: own.filter(g => !g.corrects_id && isForAnotherMonth(g)),
      corrections: own.filter(g => g.corrects_id),
    }
  })
  const soFar = months.filter(m => !m.isFuture)
  const steps = axisSteps(Math.max(...months.map(m => m.total)))
  const top = steps[steps.length - 1]
  const emptyText = (isFuture: boolean) => isFuture ? 'Not yet' : 'No entry'

  const stats = [
    { label: `Total giving for ${year}`, value: formatMoney(total), note: '' },
    {
      label: 'Months with giving',
      value: soFar.length ? `${soFar.filter(m => m.total > 0).length} of ${soFar.length}` : 'Not started',
      note: soFar.length > 0 && soFar.length < 12 ? 'So far this year' : '',
    },
    {
      label: 'Last gift',
      value: lastGift ? formatMoney(lastGift.amount) : '—',
      note: lastGift ? `${categoryOf(lastGift)}, ${formatDay(lastGift.transaction_date)}` : '',
    },
  ]

  const control: React.CSSProperties = {
    height: 34, borderRadius: 8, border: '0.5px solid var(--dm-border)', background: 'var(--dm-bg-card)',
    fontFamily: FONT, fontWeight: 600, fontSize: 13, color: 'var(--dm-text-body)', padding: '0 12px', cursor: 'pointer',
  }
  const cell: React.CSSProperties = {
    padding: '10px 12px', borderTop: '0.5px solid var(--dm-border-soft)', fontFamily: FONT, fontSize: 13,
    color: 'var(--dm-text-body)', textAlign: 'right', fontVariantNumeric: 'tabular-nums', whiteSpace: 'nowrap',
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
      <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
        <select aria-label="Year" value={year} onChange={e => { setYear(Number(e.target.value)); setActive(null) }} style={control}>
          {years.map(y => <option key={y} value={y}>{y}</option>)}
        </select>
        <button type="button" onClick={() => setExporting(true)} style={control}>Export</button>
      </div>

      <div style={{ display: 'grid', gridTemplateColumns: isMobile ? '1fr' : 'repeat(3, 1fr)', gap: 12 }}>
        {stats.map(s => (
          <div key={s.label} style={{ ...card, padding: '16px 20px' }}>
            <div style={muted}>{s.label}</div>
            <div style={{ marginTop: 4, fontFamily: HEADING, fontWeight: 700, fontSize: 22, color: 'var(--dm-text-ink)', fontVariantNumeric: 'tabular-nums' }}>{s.value}</div>
            {s.note && <div style={{ ...muted, marginTop: 2 }}>{s.note}</div>}
          </div>
        ))}
      </div>

      <section style={card} aria-labelledby="giving-by-category">
        <h2 id="giving-by-category" style={{ ...cardTitle, marginBottom: 8 }}>By category</h2>
        {categories.length === 0 && <div style={{ ...muted, fontSize: 13 }}>No giving recorded for {year}.</div>}
        {categories.map(c => (
          <div key={c.name} style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '6px 0', fontFamily: FONT, fontSize: 13, color: 'var(--dm-text-body)' }}>
            <span aria-hidden="true" style={{ width: 10, height: 10, borderRadius: 3, background: c.color, flexShrink: 0 }} />
            <span style={{ flex: 1 }}>{c.name}</span>
            <strong style={{ color: 'var(--dm-text-ink)', fontVariantNumeric: 'tabular-nums' }}>{formatMoney(c.total)}</strong>
          </div>
        ))}
      </section>

      <section style={card} aria-labelledby="giving-by-month">
        <h2 id="giving-by-month" style={cardTitle}>Giving in {year}</h2>
        <div style={{ ...muted, marginTop: 2 }}>By the month each gift is for</div>

        <div style={{ position: 'relative', height: 240, margin: '22px 0 0', paddingLeft: 52 }}>
          {steps.map(step => (
            <div key={step} aria-hidden="true" style={{ position: 'absolute', left: 0, right: 0, bottom: `${(step / top) * 100}%`, display: 'flex', alignItems: 'center', height: 0 }}>
              <span style={{ width: 44, textAlign: 'right', fontFamily: FONT, fontSize: 11, color: 'var(--dm-chart-tick)' }}>{formatMoneyAxis(step)}</span>
              <span style={{ flex: 1, marginLeft: 8, borderTop: `1px ${step ? 'dashed' : 'solid'} var(--dm-chart-grid)` }} />
            </div>
          ))}
          <div style={{ position: 'relative', height: '100%', display: 'grid', gridTemplateColumns: 'repeat(12, 1fr)', gap: isMobile ? 4 : 10 }}>
            {months.map((m, i) => (
              <div
                key={m.name}
                tabIndex={0}
                role="img"
                aria-label={`${m.label}, ${m.total ? formatMoney(m.total) : emptyText(m.isFuture).toLowerCase()}`}
                onMouseEnter={() => setActive(i)}
                onMouseLeave={() => setActive(null)}
                onFocus={() => setActive(i)}
                onBlur={() => setActive(null)}
                style={{ position: 'relative', display: 'flex', flexDirection: 'column', justifyContent: 'flex-end', alignItems: 'center', borderRadius: 6, background: active === i ? 'rgba(79, 107, 237, 0.07)' : 'none' }}
              >
                {m.total <= 0 && (
                  <span aria-hidden="true" style={{ writingMode: 'vertical-rl', transform: 'rotate(180deg)', marginBottom: 8, fontFamily: FONT, fontSize: 11, color: 'var(--dm-text-muted)', opacity: m.isFuture ? 0.6 : 1 }}>
                    {m.total ? formatMoney(m.total) : emptyText(m.isFuture)}
                  </span>
                )}
                {m.total > 0 && (
                  <div style={{ width: '100%', maxWidth: 38, height: `${(m.total / top) * 100}%`, display: 'flex', flexDirection: 'column-reverse', borderRadius: '4px 4px 0 0', overflow: 'hidden' }}>
                    {m.parts.filter(p => p.total > 0).map((p, k, shown) => (
                      <div key={p.name} style={{ flex: `${p.total} 0 0`, background: p.color, borderTop: k < shown.length - 1 ? '1px solid var(--dm-bg-card)' : 'none' }} />
                    ))}
                  </div>
                )}
                {active === i && (
                  <div style={{ position: 'absolute', bottom: '55%', [i < 6 ? 'left' : 'right']: '60%', zIndex: 5, width: isMobile ? 170 : 220, padding: '10px 12px', borderRadius: 10, background: 'var(--dm-bg-card)', border: '0.5px solid var(--dm-border)', boxShadow: '0 8px 24px rgba(0,0,0,0.14)', fontFamily: FONT, fontSize: 12, lineHeight: 1.6, color: 'var(--dm-text-body)', pointerEvents: 'none' }}>
                    <strong style={{ color: 'var(--dm-text-ink)' }}>{m.label}</strong>
                    {m.total === 0 && m.parts.length === 0 && <div>{m.isFuture ? "This month hasn't come yet" : 'Nothing recorded for this month'}</div>}
                    {m.parts.map(p => (
                      <div key={p.name} style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                        <span style={{ width: 8, height: 8, borderRadius: 2, background: p.color, flexShrink: 0 }} />
                        <span style={{ flex: 1 }}>{p.name}</span>
                        <span>{formatMoney(p.total)}</span>
                      </div>
                    ))}
                    {m.parts.length > 1 && (
                      <div style={{ display: 'flex', justifyContent: 'space-between', fontWeight: 600, color: 'var(--dm-text-ink)' }}><span>Total</span><span>{formatMoney(m.total)}</span></div>
                    )}
                    {m.paidEarly.map(g => (
                      <div key={g.id} style={{ color: 'var(--dm-text-secondary)' }}>{formatMoney(g.amount)} paid early, {formatDay(g.transaction_date)}</div>
                    ))}
                    {m.corrections.map(g => (
                      <div key={g.id} style={{ color: 'var(--dm-text-secondary)' }}>{formatMoney(g.amount)} corrected {formatDay(new Date(g.created_at))}</div>
                    ))}
                  </div>
                )}
              </div>
            ))}
          </div>
        </div>
        <div aria-hidden="true" style={{ display: 'grid', gridTemplateColumns: 'repeat(12, 1fr)', gap: isMobile ? 4 : 10, paddingLeft: 52, marginTop: 8 }}>
          {months.map(m => (
            <span key={m.name} style={{ textAlign: 'center', fontFamily: FONT, fontSize: 11, color: 'var(--dm-chart-tick)' }}>{m.name.slice(0, isMobile ? 1 : 3)}</span>
          ))}
        </div>

        <button type="button" aria-expanded={showTable} onClick={() => setShowTable(!showTable)} style={{ ...link, marginTop: 18 }}>
          {showTable ? 'Hide table' : 'View as table'}
        </button>
        {showTable && (
          <div style={{ overflowX: 'auto', marginTop: 12 }}>
            <table style={{ width: '100%', borderCollapse: 'collapse' }}>
              <thead>
                <tr>
                  {['Month', 'Received', 'Giving for this month', 'Paid early'].map((h, i) => (
                    <th key={h} scope="col" style={{ ...cell, borderTop: 'none', textAlign: i ? 'right' : 'left', fontWeight: 600, fontSize: 11.5, color: 'var(--dm-text-muted)' }}>{h}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {months.map(m => (
                  <tr key={m.name}>
                    <th scope="row" style={{ ...cell, textAlign: 'left', fontWeight: 600, color: 'var(--dm-text-ink)' }}>{m.name}</th>
                    <td style={cell}>{m.received ? formatMoney(m.received) : '—'}</td>
                    <td style={cell}>{m.total ? formatMoney(m.total) : emptyText(m.isFuture)}</td>
                    <td style={cell}>{m.paidEarly.length ? m.paidEarly.map(g => <div key={g.id}>{formatMoney(g.amount)} on {formatDay(g.transaction_date)}</div>) : '—'}</td>
                  </tr>
                ))}
                <tr>
                  <th scope="row" style={{ ...cell, textAlign: 'left', fontWeight: 700, color: 'var(--dm-text-ink)' }}>Total</th>
                  <td style={{ ...cell, fontWeight: 700, color: 'var(--dm-text-ink)' }}>{formatMoney(months.reduce((t, m) => t + m.received, 0))}</td>
                  <td style={{ ...cell, fontWeight: 700, color: 'var(--dm-text-ink)' }}>{formatMoney(total)}</td>
                  <td style={cell} />
                </tr>
              </tbody>
            </table>
          </div>
        )}
      </section>

      {exporting && (
        <ExportModal
          title={`${memberName}, Giving ${year}`}
          columns={['Month', 'Received', 'Giving for this month', 'Paid early']}
          rows={[
            ...months.map(m => [
              m.label,
              { money: m.received || null },
              m.total ? { money: m.total } : emptyText(m.isFuture),
              m.paidEarly.map(g => `${accounting(g.amount)} on ${formatDay(g.transaction_date)}`).join('; '),
            ]),
            ['Total', { money: months.reduce((t, m) => t + m.received, 0) }, { money: total }, ''],
          ]}
          filename={`giving-${(memberNumber ?? memberName).toLowerCase().replace(/[^a-z0-9]+/g, '-')}-${year}`}
          onClose={() => setExporting(false)}
        />
      )}
    </div>
  )
}
