import { useSidebar } from '../contexts/SidebarContext'

const SANS = "'IBM Plex Sans', system-ui, sans-serif"
const quiet: React.CSSProperties = {
  height: 36, padding: '0 16px', borderRadius: 8, border: '0.5px solid var(--dm-border)', background: 'var(--dm-bg-card)',
  fontFamily: SANS, fontWeight: 600, fontSize: 13, color: 'var(--dm-text-body)', cursor: 'pointer', whiteSpace: 'nowrap',
}

interface Props {
  message?: string
  saveLabel: string
  submitting: boolean
  discardLabel?: string
  onDiscard: () => void
  onSaveAnother?: () => void
}

/** The bar fixed to the bottom of a form page. It starts where the sidebar ends, open or closed. */
export function FormSaveBar({ message, saveLabel, submitting, discardLabel = 'Discard', onDiscard, onSaveAnother }: Props) {
  const { collapsed, isMobile } = useSidebar()
  // A phone has room for two buttons. The arrow at the top still leaves the page.
  const fit: React.CSSProperties = isMobile ? { flex: 1, padding: '0 8px' } : {}
  return (
    <>
      <div className="form-save-bar" style={{
        position: 'fixed', bottom: 0, left: isMobile ? 0 : collapsed ? 60 : 220, right: 0, zIndex: 30,
        background: 'var(--dm-bg-card)', borderTop: '0.5px solid var(--dm-border)', padding: isMobile ? '10px 16px' : '12px 32px',
        display: 'flex', alignItems: 'center', gap: isMobile ? 8 : 12, transition: 'left 0.2s ease',
      }}>
        {!isMobile && <span style={{ fontFamily: SANS, fontSize: 12, color: '#9CA3AF', flex: 1 }}>{message}</span>}
        {!(isMobile && onSaveAnother) && <button type="button" className="form-quiet-btn" onClick={onDiscard} style={{ ...quiet, ...fit }}>{discardLabel}</button>}
        {onSaveAnother && <button type="button" className="form-quiet-btn" disabled={submitting} onClick={onSaveAnother} style={{ ...quiet, ...fit }}>Save and add another</button>}
        <button
          type="submit"
          disabled={submitting}
          style={{ height: 36, padding: '0 20px', borderRadius: 8, border: 'none', background: submitting ? '#A5B4FC' : '#4F6BED', fontFamily: SANS, fontWeight: 600, fontSize: 13, color: '#fff', cursor: submitting ? 'not-allowed' : 'pointer', whiteSpace: 'nowrap', ...fit }}
        >
          {submitting ? 'Saving…' : saveLabel}
        </button>
      </div>
      <div style={{ height: 64 }} />
    </>
  )
}
