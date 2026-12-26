import { useEffect, useRef, useState } from 'react'
import { toast } from 'sonner'
import { useMoney } from '../../contexts/CurrencyContext'
import { exportOfferingSheetExcel, exportOfferingSheetPdf } from '../../lib/exportOfferingSheet'
import { SHEET_MONTHS, loadOfferingSheet, sheetAmount } from '../../lib/offeringSheet'
import type { OfferingSheet } from '../../lib/offeringSheet'
import { supabase } from '../../lib/supabase'

const FONT = "'IBM Plex Sans', system-ui, sans-serif"

interface OfferingType { id: string; name: string }

interface Props {
  orgId: string
  churchName: string
  branchId: string | null
  branchName: string | null
  isMobile: boolean
}

const css = `
  .os-box { overflow: auto; max-height: max(340px, calc(100vh - 410px)); border: 1px solid var(--dm-border-strong); background: var(--dm-bg-card); }
  .os { border-collapse: separate; border-spacing: 0; width: 100%; font-family: ${FONT}; font-size: 12px; font-variant-numeric: tabular-nums; color: var(--dm-text-body); }
  .os th, .os td { height: 21px; box-sizing: border-box; padding: 0 6px; line-height: 16px; white-space: nowrap; font-weight: 400; text-align: right; border-right: 1px solid var(--dm-border); border-bottom: 1px solid var(--dm-border); }
  .os tr > :last-child { border-right: none; }
  .os .no { position: sticky; left: 0; z-index: 1; width: 38px; min-width: 38px; max-width: 38px; padding: 0 4px; text-align: center; color: var(--dm-text-secondary); background: var(--dm-bg-muted); }
  .os .name { position: sticky; left: 38px; z-index: 1; max-width: 220px; overflow: hidden; text-overflow: ellipsis; text-align: left; color: var(--dm-text-ink); background: var(--dm-bg-card); border-right: 1px solid var(--dm-border-strong); }
  .os .number { text-align: left; color: var(--dm-text-secondary); }
  .os .sum { font-weight: 600; color: var(--dm-text-ink); }
  .os thead th { position: sticky; top: 0; z-index: 2; height: 24px; text-align: center; font-weight: 600; color: var(--dm-text-body); background: var(--dm-bg-muted); border-bottom-color: var(--dm-border-strong); }
  .os tfoot th, .os tfoot td { position: sticky; bottom: 0; z-index: 2; height: 24px; font-weight: 600; color: var(--dm-text-ink); background: var(--dm-bg-muted); border-top: 1px solid var(--dm-border-strong); border-bottom: none; }
  .os thead .no, .os thead .name, .os tfoot .no, .os tfoot .name { z-index: 3; background: var(--dm-bg-muted); }
  .os tbody tr:hover td, .os tbody tr:hover .name { background: var(--dm-bg-tint); }
  .os-menu button:hover, .os-menu button:focus-visible { background: var(--dm-bg-surface) !important; }
  @media (max-width: 767px) { .os .name { max-width: 140px; } }
`

/** Every member down the side, the months across, one offering type at a time. */
export function PersonalOfferings({ orgId, churchName, branchId, branchName, isMobile }: Props) {
  const { currencyCode, currencySymbol } = useMoney()
  const thisYear = new Date().getFullYear()
  const [types, setTypes] = useState<OfferingType[] | null>(null)
  const [years, setYears] = useState<number[]>([thisYear])
  const [typeId, setTypeId] = useState('')
  const [year, setYear] = useState(thisYear)
  // Which request the sheet belongs to, so old amounts are never shown under a new heading.
  const [loaded, setLoaded] = useState<{ key: string; sheet: OfferingSheet | null } | null>(null)
  const [failed, setFailed] = useState(false)
  const [attempt, setAttempt] = useState(0)
  const [menuOpen, setMenuOpen] = useState(false)
  const [exporting, setExporting] = useState(false)
  const menuRef = useRef<HTMLDivElement>(null)

  // The types marked as personal offerings, and the years that have any.
  useEffect(() => {
    let cancelled = false
    const edge = (ascending: boolean) => supabase.from('transactions').select('credit_month')
      .eq('org_id', orgId).eq('is_voided', false).not('member_id', 'is', null)
      .order('credit_month', { ascending }).limit(1)
    Promise.all([
      supabase.from('transaction_categories').select('id, name')
        .eq('org_id', orgId).eq('type', 'income').eq('allow_individual', true).order('name'),
      edge(true), edge(false),
    ]).then(([list, first, last]) => {
      if (cancelled) return
      if (list.error || first.error || last.error) { setFailed(true); return }
      const found = (list.data ?? []) as OfferingType[]
      const yearOf = (rows: { credit_month: string }[]) => rows[0] ? Number(rows[0].credit_month.slice(0, 4)) : thisYear
      const from = Math.min(thisYear, yearOf(first.data ?? []))
      const to = Math.max(thisYear, yearOf(last.data ?? []))
      setFailed(false)
      setTypes(found)
      setTypeId(current => found.some(t => t.id === current) ? current : (found.find(t => /tithe/i.test(t.name)) ?? found[0])?.id ?? '')
      setYears(Array.from({ length: to - from + 1 }, (_, i) => to - i))
    })
    return () => { cancelled = true }
  }, [orgId, thisYear, attempt])

  const key = [orgId, branchId, typeId, year, attempt].join()
  useEffect(() => {
    if (!typeId) return
    let cancelled = false
    loadOfferingSheet({ orgId, branchId, categoryId: typeId, year })
      .then(sheet => { if (!cancelled) setLoaded({ key, sheet }) })
      .catch(error => {
        console.error('Could not load the offerings sheet:', error)
        if (!cancelled) setLoaded({ key, sheet: null })
      })
    return () => { cancelled = true }
  }, [key, orgId, branchId, typeId, year])

  useEffect(() => {
    if (!menuOpen) return
    const onPointerDown = (e: PointerEvent) => { if (!menuRef.current?.contains(e.target as Node)) setMenuOpen(false) }
    const onKeyDown = (e: KeyboardEvent) => { if (e.key === 'Escape') setMenuOpen(false) }
    document.addEventListener('pointerdown', onPointerDown)
    document.addEventListener('keydown', onKeyDown)
    return () => {
      document.removeEventListener('pointerdown', onPointerDown)
      document.removeEventListener('keydown', onKeyDown)
    }
  }, [menuOpen])

  const sheet = loaded?.key === key ? loaded.sheet : undefined
  const broken = failed || sheet === null
  const offering = types?.find(t => t.id === typeId)?.name ?? ''

  const runExport = async (kind: 'pdf' | 'excel') => {
    setMenuOpen(false)
    setExporting(true)
    try {
      // Loaded again so the file has anyone added since this page was opened.
      const fresh = await loadOfferingSheet({ orgId, branchId, categoryId: typeId, year })
      setLoaded({ key, sheet: fresh })
      const data = { sheet: fresh, offering, year, churchName, branchName, currencyCode }
      if (kind === 'pdf') await exportOfferingSheetPdf(data)
      else exportOfferingSheetExcel(data)
      toast.success(`${kind === 'pdf' ? 'PDF' : 'Excel sheet'} downloaded with ${fresh.rows.length.toLocaleString('en-US')} ${fresh.rows.length === 1 ? 'member' : 'members'}`)
    } catch (error) {
      console.error('Could not export the offerings sheet:', error)
      toast.error("The file wasn't made because not everything loaded. Please try again.")
    } finally {
      setExporting(false)
    }
  }

  const muted: React.CSSProperties = { fontFamily: FONT, fontSize: 12.5, color: 'var(--dm-text-secondary)' }
  const control: React.CSSProperties = {
    height: 34, borderRadius: 8, border: '0.5px solid var(--dm-border-soft)', background: 'var(--dm-bg-card)',
    fontFamily: FONT, fontSize: 13, color: 'var(--dm-text-body)', padding: '0 10px', cursor: 'pointer',
  }
  const field = (id: string, label: string, select: React.ReactNode) => (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
      <label htmlFor={id} style={{ ...muted, fontSize: 12 }}>{label}</label>
      {select}
    </div>
  )

  if (types?.length === 0) {
    return (
      <div style={{ ...muted, fontSize: 13, padding: '48px 20px', textAlign: 'center' }}>
        No offering type is marked for individual giving yet. You can set that on the income categories in Settings.
      </div>
    )
  }

  return (
    <div>
      <style>{css}</style>
      <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'flex-end', gap: 10, marginBottom: 10 }}>
        {field('os-type', 'Offering type', (
          <select id="os-type" value={typeId} onChange={e => setTypeId(e.target.value)} style={{ ...control, minWidth: 150 }}>
            {(types ?? []).map(t => <option key={t.id} value={t.id}>{t.name}</option>)}
          </select>
        ))}
        {field('os-year', 'Year', (
          <select id="os-year" value={year} onChange={e => setYear(Number(e.target.value))} style={control}>
            {years.map(y => <option key={y} value={y}>{y}</option>)}
          </select>
        ))}
        <div ref={menuRef} style={{ position: 'relative', marginLeft: isMobile ? 0 : 'auto' }}>
          <button
            type="button"
            aria-haspopup="menu"
            aria-expanded={menuOpen}
            disabled={!sheet || exporting}
            onClick={() => setMenuOpen(!menuOpen)}
            style={{ ...control, fontWeight: 600, display: 'inline-flex', alignItems: 'center', gap: 6, opacity: !sheet || exporting ? 0.5 : 1 }}
          >
            {exporting ? 'Exporting…' : 'Export'}
            <svg width="11" height="11" viewBox="0 0 16 16" fill="none" aria-hidden="true"><path d="M4 6l4 4 4-4" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" /></svg>
          </button>
          {menuOpen && (
            <div role="menu" className="os-menu" style={{ position: 'absolute', top: 'calc(100% + 6px)', [isMobile ? 'left' : 'right']: 0, zIndex: 20, width: 170, padding: 5, borderRadius: 9, background: 'var(--dm-bg-card)', border: '0.5px solid var(--dm-border-soft)', boxShadow: '0 8px 24px rgba(0,0,0,0.12)' }}>
              {([['pdf', 'PDF'], ['excel', 'Excel sheet']] as const).map(([kind, name]) => (
                <button key={kind} type="button" role="menuitem" onClick={() => void runExport(kind)} style={{ display: 'block', width: '100%', padding: '8px 10px', border: 'none', borderRadius: 6, background: 'none', textAlign: 'left', fontFamily: FONT, fontSize: 13, color: 'var(--dm-text-body)', cursor: 'pointer' }}>
                  {name}
                </button>
              ))}
            </div>
          )}
        </div>
      </div>

      {!sheet ? (
        <div role={broken ? 'alert' : 'status'} style={{ ...muted, fontSize: 13, padding: '48px 20px', textAlign: 'center', border: '1px solid var(--dm-border)', background: 'var(--dm-bg-card)' }}>
          {broken ? (
            <>Couldn't load every member. <button type="button" onClick={() => setAttempt(n => n + 1)} style={{ background: 'none', border: 'none', padding: 0, font: 'inherit', fontWeight: 600, color: '#4F6BED', cursor: 'pointer' }}>Try again</button></>
          ) : 'Loading…'}
        </div>
      ) : (
        <>
          <div className="os-box" role="region" aria-label={`${offering} for ${year}`} tabIndex={0}>
            <table className="os">
              <thead>
                <tr>
                  <th scope="col" className="no">No.</th>
                  <th scope="col" className="name" style={{ textAlign: 'left' }}>Member</th>
                  <th scope="col" className="number" style={{ textAlign: 'left' }}>Member no.</th>
                  {SHEET_MONTHS.map(m => <th key={m} scope="col">{m}</th>)}
                  <th scope="col">Total</th>
                </tr>
              </thead>
              <tbody>
                {sheet.rows.map((row, i) => (
                  <tr key={row.id}>
                    <td className="no">{i + 1}</td>
                    <th scope="row" className="name" title={row.name}>{row.name}</th>
                    <td className="number">{row.memberNumber}</td>
                    {row.months.map((amount, m) => <td key={m}>{sheetAmount(amount, sheet.decimals)}</td>)}
                    <td className="sum">{sheetAmount(row.total, sheet.decimals)}</td>
                  </tr>
                ))}
              </tbody>
              <tfoot>
                <tr>
                  <td className="no" />
                  <th scope="row" className="name">Total</th>
                  <td className="number" />
                  {sheet.monthTotals.map((amount, m) => <td key={m}>{sheetAmount(amount, sheet.decimals)}</td>)}
                  <td className="sum">{sheetAmount(sheet.total, sheet.decimals)}</td>
                </tr>
              </tfoot>
            </table>
          </div>
          <div style={{ ...muted, fontSize: 12, marginTop: 8 }}>
            {sheet.rows.length.toLocaleString('en-US')} {sheet.rows.length === 1 ? 'member' : 'members'}. Amounts in {currencySymbol}, under the month each offering is for.
            {sheet.total === null && ` No ${offering} under a member's name for ${year}.`}
          </div>
        </>
      )}
    </div>
  )
}
