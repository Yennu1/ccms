import { useEffect, useState } from 'react'
import { ACTIVITY_COLUMNS } from '../lib/financeActivity'
import type { ActivityRow } from '../lib/financeActivity'
import { ENTRY } from '../lib/financeEntry'
import type { EntryKind } from '../lib/financeEntry'
import { supabase } from '../lib/supabase'
import { ActivityList } from './ActivityList'

/** Every edit, void and correction of one gift or expense. Shows nothing when it was never changed. */
export function EntryHistory({ kind = 'gift', entryId }: { kind?: EntryKind; entryId: string }) {
  const [rows, setRows] = useState<ActivityRow[]>([])

  useEffect(() => {
    let cancelled = false
    supabase.from('audit_logs')
      .select(ACTIVITY_COLUMNS)
      .eq('table_name', ENTRY[kind].table)
      .eq('record_id', entryId)
      .order('created_at', { ascending: false })
      .then(({ data }) => { if (!cancelled) setRows((data ?? []) as unknown as ActivityRow[]) })
    return () => { cancelled = true }
  }, [kind, entryId])

  if (rows.length === 0) return null
  return (
    <section aria-labelledby="entry-history" style={{ background: 'var(--dm-bg-card)', border: '0.5px solid var(--dm-border-soft)', borderRadius: 12, overflow: 'hidden' }}>
      <h2 id="entry-history" style={{ margin: 0, padding: '16px 20px 4px', fontFamily: "'IBM Plex Sans', system-ui, sans-serif", fontWeight: 600, fontSize: 13, color: 'var(--dm-text-ink)' }}>
        Changes to this entry
      </h2>
      <ActivityList rows={rows} showEntry={false} />
    </section>
  )
}
