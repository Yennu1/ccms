import { useState, useEffect } from 'react'
import { useParams, useNavigate } from 'react-router-dom'
import { toast } from 'sonner'
import { supabase } from '../../lib/supabase'
import { useMoney } from '../../contexts/CurrencyContext'

// ─── Types ────────────────────────────────────────────────────────────────────

interface EventRow {
  id: string
  org_id: string
  branch_id: string | null
  name: string
  event_type: string | null
  status: string | null
  starts_at: string
  ends_at: string | null
  speaker: string | null
  location: string | null
  description: string | null
  recurrence_rule: unknown
  parent_event_id: string | null
  occurrence_number: number | null
  branches: { id: string; name: string } | null
}

interface ParentEvent { id: string; name: string }

interface TxRow {
  id: string
  member_id: string | null
  amount: number
  payment_method: string
  transaction_date: string
  reference_number: string | null
  is_collective: boolean
  transaction_categories: { id: string; name: string } | null
  member: { first_name: string; last_name: string; member_number: string | null } | null
}

// ─── Constants ────────────────────────────────────────────────────────────────

const EVENT_TYPE_STYLES: Record<string, { bg: string; color: string; dot: string; label: string }> = {
  sunday_service:          { bg: 'var(--etype-sunday-bg)',     color: 'var(--etype-sunday-fg)',     dot: 'var(--etype-sunday-dot)',     label: 'Sunday Service' },
  midweek_service:         { bg: 'var(--etype-midweek-bg)',    color: 'var(--etype-midweek-fg)',    dot: 'var(--etype-midweek-dot)',    label: 'Midweek Service' },
  prayer_meeting:          { bg: 'var(--etype-prayer-bg)',     color: 'var(--etype-prayer-fg)',     dot: 'var(--etype-prayer-dot)',     label: 'Prayer Meeting' },
  youth_service:           { bg: 'var(--etype-youth-bg)',      color: 'var(--etype-youth-fg)',      dot: 'var(--etype-youth-dot)',      label: 'Youth Service' },
  special_programme:       { bg: 'var(--etype-special-bg)',    color: 'var(--etype-special-fg)',    dot: 'var(--etype-special-dot)',    label: 'Special Programme' },
  outreach:                { bg: 'var(--etype-outreach-bg)',   color: 'var(--etype-outreach-fg)',   dot: 'var(--etype-outreach-dot)',   label: 'Outreach' },
  conference:              { bg: 'var(--etype-conference-bg)', color: 'var(--etype-conference-fg)', dot: 'var(--etype-conference-dot)', label: 'Conference' },
  funeral_burial_service:  { bg: 'var(--etype-funeral-bg)',    color: 'var(--etype-funeral-fg)',    dot: 'var(--etype-funeral-dot)',    label: 'Funeral/Burial' },
  custom:                  { bg: 'var(--etype-custom-bg)',     color: 'var(--etype-custom-fg)',     dot: 'var(--etype-custom-dot)',     label: 'Custom' },
}

const CATEGORY_STYLES: Record<string, { bg: string; color: string; dot: string }> = {
  tithe:        { bg: 'var(--cat-tithe-bg)',        color: 'var(--cat-tithe-fg)',        dot: 'var(--cat-tithe-dot)' },
  offering:     { bg: 'var(--cat-offering-bg)',     color: 'var(--cat-offering-fg)',     dot: 'var(--cat-offering-dot)' },
  building:     { bg: 'var(--cat-building-bg)',     color: 'var(--cat-building-fg)',     dot: 'var(--cat-building-dot)' },
  welfare:      { bg: 'var(--cat-welfare-bg)',      color: 'var(--cat-welfare-fg)',      dot: 'var(--cat-welfare-dot)' },
  thanksgiving: { bg: 'var(--cat-thanksgiving-bg)', color: 'var(--cat-thanksgiving-fg)', dot: 'var(--cat-thanksgiving-dot)' },
  special:      { bg: 'var(--cat-special-bg)',      color: 'var(--cat-special-fg)',      dot: 'var(--cat-special-dot)' },
}

const AVATAR_PALETTE = [
  { bg: 'var(--avatar-1-bg)', color: 'var(--avatar-1-fg)' },
  { bg: 'var(--avatar-2-bg)', color: 'var(--avatar-2-fg)' },
  { bg: 'var(--avatar-3-bg)', color: 'var(--avatar-3-fg)' },
  { bg: 'var(--avatar-4-bg)', color: 'var(--avatar-4-fg)' },
  { bg: 'var(--avatar-5-bg)', color: 'var(--avatar-5-fg)' },
  { bg: 'var(--avatar-6-bg)', color: 'var(--avatar-6-fg)' },
  { bg: 'var(--avatar-7-bg)', color: 'var(--avatar-7-fg)' },
  { bg: 'var(--avatar-8-bg)', color: 'var(--avatar-8-fg)' },
]

// ─── Helpers ──────────────────────────────────────────────────────────────────

function getAvatarColor(first: string, last: string) {
  let hash = 0
  for (const c of (first + last).toLowerCase()) hash = c.charCodeAt(0) + ((hash << 5) - hash)
  return AVATAR_PALETTE[Math.abs(hash) % AVATAR_PALETTE.length]
}

function getEventTypeStyle(type: string | null) {
  return EVENT_TYPE_STYLES[type ?? ''] ?? { bg: 'var(--etype-funeral-bg)', color: 'var(--etype-funeral-fg)', dot: 'var(--etype-funeral-dot)', label: type ?? 'Event' }
}

function getCatStyle(name: string) {
  const l = (name ?? '').toLowerCase()
  if (l === 'tithe') return CATEGORY_STYLES.tithe
  if (l === 'offering') return CATEGORY_STYLES.offering
  if (l.includes('building')) return CATEGORY_STYLES.building
  if (l === 'welfare') return CATEGORY_STYLES.welfare
  if (l === 'thanksgiving') return CATEGORY_STYLES.thanksgiving
  if (l.includes('special')) return CATEGORY_STYLES.special
  return CATEGORY_STYLES.offering
}

function formatDate(iso: string) {
  try { return new Date(iso).toLocaleDateString('en-GH', { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' }) }
  catch { return iso }
}

function formatTime(iso: string) {
  try { return new Date(iso).toLocaleTimeString('en-GH', { hour: '2-digit', minute: '2-digit' }) }
  catch { return '' }
}

// ─── Icons ────────────────────────────────────────────────────────────────────

function BackArrowIcon() {
  return <svg width="18" height="18" viewBox="0 0 18 18" fill="none"><path d="M11 14L6 9l5-5" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" /></svg>
}
function ArrowRightIcon() {
  return <svg width="13" height="13" viewBox="0 0 16 16" fill="none" style={{ flexShrink: 0 }}><path d="M3 8h10M9 4l4 4-4 4" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" /></svg>
}

// ─── Sub-components ───────────────────────────────────────────────────────────

function CollectiveAvatar({ size = 28 }: { size?: number }) {
  return (
    <div style={{ width: size, height: size, borderRadius: '50%', background: 'var(--cat-welfare-bg)', color: 'var(--cat-welfare-fg)', display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>
      <svg width={size * 0.5} height={size * 0.5} viewBox="0 0 16 16" fill="none">
        <circle cx="9.5" cy="6" r="3.5" stroke="currentColor" strokeWidth="1.3" />
        <path d="M9.5 4.5v1.5l1 1" stroke="currentColor" strokeWidth="1.2" strokeLinecap="round" strokeLinejoin="round" />
        <path d="M4 10.5A5.5 5.5 0 0 1 9.5 6" stroke="currentColor" strokeWidth="1.2" strokeLinecap="round" />
        <circle cx="4" cy="12" r="2" stroke="currentColor" strokeWidth="1.2" />
        <circle cx="8" cy="13.5" r="1.5" stroke="currentColor" strokeWidth="1.2" />
      </svg>
    </div>
  )
}

function MemberAvatar({ first, last, size = 32 }: { first: string; last: string; size?: number }) {
  const initials = `${first[0] ?? ''}${last[0] ?? ''}`.toUpperCase()
  const { bg, color } = getAvatarColor(first, last)
  return (
    <div style={{ width: size, height: size, borderRadius: '50%', background: bg, color, fontFamily: "'IBM Plex Sans', system-ui, sans-serif", fontWeight: 600, fontSize: size < 36 ? 11 : 14, display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>
      {initials}
    </div>
  )
}

// ─── Giving ────────────────────────────────────────────────────────────

function EventGiving({ eventId }: { eventId: string }) {
  const { formatMoney } = useMoney()
  const navigate = useNavigate()
  const [transactions, setTransactions] = useState<TxRow[]>([])
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    supabase.from('transactions')
      .select(`id, member_id, amount, payment_method, transaction_date, reference_number, is_collective, transaction_categories(id, name), member:members!transactions_member_id_fkey(first_name, last_name, member_number)`)
      .eq('event_id', eventId)
      .eq('is_voided', false)
      .order('transaction_date', { ascending: false })
      .then(({ data }) => { setTransactions((data ?? []) as unknown as TxRow[]); setLoading(false) })
  }, [eventId])

  const total = transactions.reduce((s, t) => s + t.amount, 0)

  const th: React.CSSProperties = { padding: '10px 16px', fontFamily: "'IBM Plex Sans', system-ui, sans-serif", fontWeight: 500, fontSize: 10.5, color: 'var(--dm-text-muted)', textTransform: 'uppercase', letterSpacing: '0.06em', textAlign: 'left', borderBottom: '0.5px solid var(--dm-border-subtle)', background: 'var(--dm-bg-surface)' }

  return (
    <div>
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 16 }}>
        <div style={{ background: 'var(--dm-bg-card)', border: '0.5px solid var(--dm-border)', borderRadius: 10, padding: '12px 18px' }}>
          <div style={{ fontFamily: "'IBM Plex Sans', system-ui, sans-serif", fontSize: 10.5, letterSpacing: '0.12em', textTransform: 'uppercase', color: 'var(--dm-text-secondary)', marginBottom: 2 }}>Total Collected</div>
          <div style={{ fontFamily: "'IBM Plex Mono', monospace", fontWeight: 600, fontSize: 22, color: 'var(--dm-text-ink)' }}>{loading ? '—' : formatMoney(total)}</div>
        </div>
        <button
          onClick={() => navigate(`/donations/new?event_id=${eventId}`)}
          style={{ display: 'inline-flex', alignItems: 'center', gap: 8, height: 36, padding: '0 16px', borderRadius: 8, border: 'none', background: '#4F6BED', color: '#fff', fontFamily: "'IBM Plex Sans', system-ui, sans-serif", fontWeight: 600, fontSize: 13, cursor: 'pointer' }}
        >
          Record Giving
        </button>
      </div>

      <div style={{ background: 'var(--dm-bg-card)', border: '0.5px solid var(--dm-border-soft)', borderRadius: 10, overflow: 'hidden' }}>
        <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 13 }}>
          <thead>
            <tr>
              <th style={th}>Member</th>
              <th style={th}>Category</th>
              <th style={{ ...th, textAlign: 'right' }}>Amount</th>
              <th style={th}>Method</th>
              <th style={th}>Date</th>
              <th style={{ ...th, width: 40 }}></th>
            </tr>
          </thead>
          <tbody>
            {loading ? (
              <tr><td colSpan={6} style={{ padding: '30px 0', textAlign: 'center', fontFamily: "'IBM Plex Sans', system-ui, sans-serif", fontSize: 13, color: 'var(--dm-text-muted)' }}>Loading…</td></tr>
            ) : transactions.length === 0 ? (
              <tr><td colSpan={6} style={{ padding: '40px 0', textAlign: 'center' }}>
                <div style={{ fontFamily: "'IBM Plex Sans', system-ui, sans-serif", fontSize: 13, color: 'var(--dm-text-muted)' }}>No giving records for this event yet.</div>
              </td></tr>
            ) : transactions.map(tx => {
              const isCol = tx.is_collective === true
              const firstName = tx.member?.first_name ?? 'Anonymous'
              const lastName = tx.member?.last_name ?? ''
              const catName = tx.transaction_categories?.name ?? ''
              const catS = getCatStyle(catName)
              return (
                <tr key={tx.id} onClick={() => navigate(`/donations/${tx.id}`)} style={{ borderBottom: '0.5px solid var(--dm-border-subtle)', height: 52, background: 'var(--dm-bg-card)', cursor: 'pointer', transition: 'background 0.1s' }}
                  onMouseEnter={e => (e.currentTarget.style.background = 'var(--dm-bg-surface)')} onMouseLeave={e => (e.currentTarget.style.background = 'var(--dm-bg-card)')}>
                  <td style={{ padding: '0 16px' }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 9 }}>
                      {isCol ? <CollectiveAvatar size={28} /> : <MemberAvatar first={firstName} last={lastName || 'A'} size={28} />}
                      <div>
                        <div style={{ fontFamily: "'IBM Plex Sans', system-ui, sans-serif", fontWeight: 600, fontSize: 13, color: 'var(--dm-text-ink)' }}>
                          {isCol ? 'Collective Offering' : tx.member ? `${firstName} ${lastName}` : 'Anonymous'}
                        </div>
                        <div style={{ fontFamily: "'IBM Plex Mono', monospace", fontSize: 10, color: 'var(--dm-text-muted)' }}>
                          {isCol ? '—' : tx.member?.member_number ?? '—'}
                        </div>
                      </div>
                    </div>
                  </td>
                  <td style={{ padding: '0 16px' }}>
                    {isCol ? (
                      <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5, padding: '3px 9px', borderRadius: 999, background: 'var(--cat-tithe-bg)', color: 'var(--cat-tithe-fg)', fontFamily: "'IBM Plex Sans', system-ui, sans-serif", fontWeight: 600, fontSize: 11.5 }}>
                        <span style={{ width: 6, height: 6, borderRadius: '50%', background: '#C8964A' }} />
                        Collective
                      </span>
                    ) : (
                      <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5, padding: '3px 9px', borderRadius: 999, background: catS.bg, color: catS.color, fontFamily: "'IBM Plex Sans', system-ui, sans-serif", fontWeight: 600, fontSize: 11.5 }}>
                        <span style={{ width: 6, height: 6, borderRadius: '50%', background: catS.dot }} />
                        {catName || '—'}
                      </span>
                    )}
                  </td>
                  <td style={{ padding: '0 16px', textAlign: 'right' }}>
                    <span style={{ fontFamily: "'IBM Plex Mono', monospace", fontSize: 13, color: 'var(--dm-text-ink)', fontWeight: 600 }}>{formatMoney(tx.amount)}</span>
                  </td>
                  <td style={{ padding: '0 16px' }}>
                    <span style={{ fontFamily: "'IBM Plex Sans', system-ui, sans-serif", fontSize: 12.5, color: 'var(--dm-text-body)' }}>{tx.payment_method}</span>
                  </td>
                  <td style={{ padding: '0 16px' }}>
                    <span style={{ fontFamily: "'IBM Plex Mono', monospace", fontSize: 11.5, color: 'var(--dm-text-secondary)' }}>{tx.transaction_date}</span>
                  </td>
                  <td style={{ padding: '0 12px' }}>
                    <button onClick={e => { e.stopPropagation(); navigate(`/donations/${tx.id}`) }} style={{ width: 26, height: 26, borderRadius: 5, border: '0.5px solid var(--dm-border-soft)', background: 'var(--dm-bg-card)', display: 'grid', placeItems: 'center', color: 'var(--dm-text-secondary)', cursor: 'pointer' }}>
                      <ArrowRightIcon />
                    </button>
                  </td>
                </tr>
              )
            })}
          </tbody>
        </table>
      </div>
    </div>
  )
}

// ─── Main Component ───────────────────────────────────────────────────────────

export function EventDetailPage() {
  const { id } = useParams<{ id: string }>()
  const navigate = useNavigate()

  const [event, setEvent] = useState<EventRow | null>(null)
  const [parentEvent, setParentEvent] = useState<ParentEvent | null>(null)
  const [loading, setLoading] = useState(true)
  const [notFound, setNotFound] = useState(false)
  const [deleting, setDeleting] = useState(false)
  const [showDeleteModal, setShowDeleteModal] = useState(false)

  useEffect(() => {
    if (!id) return
    supabase.from('events').select('*, branches(id, name)').eq('id', id).single()
      .then(({ data, error }) => {
        if (error || !data) { setNotFound(true) }
        else {
          setEvent(data as EventRow)
          if ((data as EventRow).parent_event_id) {
            supabase.from('events').select('id, name').eq('id', (data as EventRow).parent_event_id!).single()
              .then(({ data: pd }) => { if (pd) setParentEvent(pd as ParentEvent) })
          }
        }
        setLoading(false)
      })
  }, [id])

  const handleDelete = async () => {
    if (!event) return
    setDeleting(true)
    const { error } = await supabase.from('events').delete().eq('id', event.id)
    if (error) { toast.error('Failed to delete event'); setDeleting(false) }
    else { toast.success('Event deleted'); navigate('/events') }
  }

  const typeStyle = getEventTypeStyle(event?.event_type ?? null)

  if (loading) return (
    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', height: 300, fontFamily: "'IBM Plex Sans', system-ui, sans-serif", fontSize: 13, color: 'var(--dm-text-muted)' }}>
      Loading event…
    </div>
  )

  if (notFound || !event) return (
    <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', padding: '80px 0', gap: 8 }}>
      <div style={{ fontFamily: "'Plus Jakarta Sans', system-ui, sans-serif", fontWeight: 600, fontSize: 18, color: 'var(--dm-text-ink)' }}>Event not found</div>
      <button onClick={() => navigate('/events')} style={{ marginTop: 8, background: 'none', border: 'none', cursor: 'pointer', fontFamily: "'IBM Plex Sans', system-ui, sans-serif", fontSize: 13, color: '#4F6BED' }}>Back to Events</button>
    </div>
  )

  return (
    <>
      {showDeleteModal && (
        <div style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.4)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 200 }} onClick={e => { if (e.target === e.currentTarget) setShowDeleteModal(false) }}>
          <div style={{ background: 'var(--dm-bg-card)', borderRadius: 12, border: '0.5px solid var(--dm-border-soft)', padding: 24, width: 420, boxShadow: '0 8px 32px rgba(0,0,0,0.12)' }}>
            <div style={{ fontFamily: "'Plus Jakarta Sans', system-ui, sans-serif", fontWeight: 600, fontSize: 16, color: 'var(--dm-text-ink)', marginBottom: 8 }}>Delete Event</div>
            <div style={{ fontFamily: "'IBM Plex Sans', system-ui, sans-serif", fontSize: 13, color: 'var(--dm-text-secondary)', marginBottom: 20, lineHeight: 1.6 }}>
              Delete <strong style={{ color: 'var(--dm-text-ink)' }}>{event.name}</strong>? This cannot be undone.
            </div>
            <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end' }}>
              <button onClick={() => setShowDeleteModal(false)} style={{ height: 36, padding: '0 16px', borderRadius: 8, border: '0.5px solid var(--dm-border-soft)', background: 'var(--dm-bg-card)', cursor: 'pointer', fontFamily: "'IBM Plex Sans', system-ui, sans-serif", fontWeight: 500, fontSize: 13, color: 'var(--dm-text-body)' }}>Cancel</button>
              <button onClick={handleDelete} disabled={deleting} style={{ height: 36, padding: '0 16px', borderRadius: 8, border: 'none', background: '#EF4444', cursor: deleting ? 'not-allowed' : 'pointer', fontFamily: "'IBM Plex Sans', system-ui, sans-serif", fontWeight: 500, fontSize: 13, color: '#fff' }}>{deleting ? 'Deleting…' : 'Delete'}</button>
            </div>
          </div>
        </div>
      )}

      {/* Header */}
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 20 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
          <button onClick={() => navigate('/events')} style={{ background: 'none', border: 'none', cursor: 'pointer', color: 'var(--dm-text-secondary)', display: 'flex', alignItems: 'center', padding: 4, borderRadius: 6 }} onMouseEnter={e => (e.currentTarget.style.color = 'var(--dm-text-ink)')} onMouseLeave={e => (e.currentTarget.style.color = 'var(--dm-text-secondary)')}>
            <BackArrowIcon />
          </button>
          <div>
            <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
              <h1 style={{ fontFamily: "'Plus Jakarta Sans', system-ui, sans-serif", fontWeight: 600, fontSize: 20, color: 'var(--dm-text-ink)', letterSpacing: '-0.02em', margin: 0 }}>{event.name}</h1>
              <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5, padding: '3px 9px', borderRadius: 999, background: typeStyle.bg, color: typeStyle.color, fontFamily: "'IBM Plex Sans', system-ui, sans-serif", fontWeight: 600, fontSize: 11.5 }}>
                <span style={{ width: 6, height: 6, borderRadius: '50%', background: typeStyle.dot }} />
                {typeStyle.label}
              </span>
            </div>
            <div style={{ fontFamily: "'IBM Plex Mono', monospace", fontSize: 12, color: 'var(--dm-text-muted)', marginTop: 4 }}>
              {formatDate(event.starts_at)} · {formatTime(event.starts_at)}
              {event.location && <span> · {event.location}</span>}
              {event.branches?.name && <span> · {event.branches.name}</span>}
            </div>
          </div>
        </div>

        <div style={{ display: 'flex', gap: 8 }}>
          <button onClick={() => navigate(`/events/${event.id}/edit`)} style={{ height: 36, padding: '0 14px', borderRadius: 8, border: '0.5px solid var(--dm-border-soft)', background: 'var(--dm-bg-card)', cursor: 'pointer', fontFamily: "'IBM Plex Sans', system-ui, sans-serif", fontWeight: 500, fontSize: 13, color: 'var(--dm-text-body)' }} onMouseEnter={e => (e.currentTarget.style.borderColor = '#D1D5DB')} onMouseLeave={e => (e.currentTarget.style.borderColor = '#E5E7EB')}>Edit Event</button>
          <button onClick={() => setShowDeleteModal(true)} style={{ height: 36, padding: '0 14px', borderRadius: 8, border: '0.5px solid #FCA5A5', background: 'var(--dm-bg-card)', cursor: 'pointer', fontFamily: "'IBM Plex Sans', system-ui, sans-serif", fontWeight: 500, fontSize: 13, color: '#EF4444' }} onMouseEnter={e => (e.currentTarget.style.background = '#FEF2F2')} onMouseLeave={e => (e.currentTarget.style.background = 'var(--dm-bg-card)')}>Delete Event</button>
        </div>
      </div>

      {/* Part of series banner */}
      {event.parent_event_id && parentEvent && (
        <div style={{ background: 'var(--dm-bg-tint)', border: '0.5px solid #C4CEEB', borderRadius: 8, padding: '10px 16px', marginBottom: 16, display: 'flex', alignItems: 'center', gap: 10 }}>
          <svg width="16" height="16" viewBox="0 0 16 16" fill="none"><path d="M8 2v12M5 5l3-3 3 3M5 11l3 3 3-3" stroke="#4F6BED" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" /></svg>
          <span style={{ fontFamily: "'IBM Plex Sans', system-ui, sans-serif", fontSize: 13, color: '#3349C7' }}>
            Part of series{event.occurrence_number ? ` · Occurrence #${event.occurrence_number}` : ''} —{' '}
            <button onClick={() => navigate(`/events/${parentEvent.id}`)} style={{ background: 'none', border: 'none', cursor: 'pointer', fontFamily: "'IBM Plex Sans', system-ui, sans-serif", fontSize: 13, color: '#4F6BED', padding: 0, textDecoration: 'underline' }}>
              {parentEvent.name}
            </button>
          </span>
        </div>
      )}

      <h2 style={{ fontFamily: "'Plus Jakarta Sans', system-ui, sans-serif", fontWeight: 600, fontSize: 15, color: 'var(--dm-text-ink)', margin: '0 0 14px' }}>Giving</h2>
      <EventGiving eventId={event.id} />
    </>
  )
}
