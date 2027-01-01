import { useRef, useState, type CSSProperties, type ReactNode } from 'react'
import { Link, useLocation, useSearchParams } from 'react-router-dom'

export interface SidebarPage {
  label: string
  path: string
  /** For pages that share one address and differ by ?tab=. */
  tabs?: string[]
}

interface Props {
  label: string
  path: string
  icon: ReactNode
  pages: SidebarPage[]
  iconOnly: boolean
  isMobile: boolean
  closeMobile: () => void
}

const SANS = "'IBM Plex Sans', system-ui, sans-serif"

/**
 * A sidebar item with pages beneath it. The item itself still opens its main page.
 * With the sidebar open the pages are listed under it. With the sidebar minimized they come out beside the icon.
 */
export function SidebarSection({ label, path, icon, pages, iconOnly, isMobile, closeMobile }: Props) {
  const { pathname } = useLocation()
  const [params] = useSearchParams()
  const inSection = pathname === path || pathname.startsWith(path + '/')

  const tab = params.get('tab') ?? ''
  const currentPage = !inSection ? undefined
    : pages[0].tabs ? (pages.find(page => page.tabs?.includes(tab)) ?? pages[0])
      : pages.find(page => pathname === page.path || pathname.startsWith(page.path + '/'))

  // Open while you are in the section. The arrow overrules that until you enter or leave the section.
  const [arrow, setArrow] = useState<{ inSection: boolean; open: boolean } | null>(null)
  const open = arrow?.inSection === inSection ? arrow.open : inSection

  const [flyoutTop, setFlyoutTop] = useState<number | null>(null)
  const closing = useRef<number | undefined>(undefined)
  const showFlyout = (row: HTMLElement) => {
    window.clearTimeout(closing.current)
    const height = 46 + pages.length * 36
    setFlyoutTop(Math.min(row.getBoundingClientRect().top, window.innerHeight - height - 8))
  }
  const hideFlyout = () => { closing.current = window.setTimeout(() => setFlyoutTop(null), 140) }

  // Highlighted itself only when none of its pages is the current one.
  const highlighted = inSection && (iconOnly || !currentPage || !open)
  const row: CSSProperties = {
    display: 'flex', alignItems: 'center', justifyContent: iconOnly ? 'center' : 'flex-start', gap: iconOnly ? 0 : 10,
    height: 40, paddingLeft: iconOnly ? 0 : 16, paddingRight: iconOnly ? 0 : 40,
    borderRadius: highlighted ? '0 8px 8px 0' : 8, borderLeft: `2px solid ${highlighted ? '#4F6BED' : 'transparent'}`,
    background: highlighted ? 'rgba(79,107,237,0.25)' : undefined, color: inSection ? '#fff' : undefined,
    fontFamily: SANS, fontWeight: 500, fontSize: 13, textDecoration: 'none',
  }

  return (
    <div
      style={{ marginBottom: 2, marginRight: 8 }}
      onMouseEnter={iconOnly ? e => showFlyout(e.currentTarget) : undefined}
      onMouseLeave={iconOnly ? hideFlyout : undefined}
      onFocus={iconOnly ? e => showFlyout(e.currentTarget) : undefined}
      onBlur={iconOnly ? hideFlyout : undefined}
    >
      <div style={{ position: 'relative' }}>
        <Link
          to={path}
          className="sb-row"
          aria-label={iconOnly ? label : undefined}
          onClick={() => {
            // On a phone the menu stays open the first time, so the pages can be seen.
            if (isMobile && open) closeMobile()
            setArrow({ inSection: true, open: true })
          }}
          style={row}
        >
          <span style={{ color: inSection ? '#7B93F5' : 'rgba(255,255,255,0.4)', display: 'flex', alignItems: 'center', flexShrink: 0 }}>{icon}</span>
          {!iconOnly && <span style={{ flex: 1, minWidth: 0 }}>{label}</span>}
        </Link>
        {!iconOnly && (
          <button
            type="button"
            className="sb-arrow"
            aria-expanded={open}
            aria-label={`${open ? 'Hide' : 'Show'} ${label} pages`}
            onClick={() => setArrow({ inSection, open: !open })}
          >
            <svg width="12" height="12" viewBox="0 0 12 12" fill="none" style={{ transform: open ? 'rotate(180deg)' : undefined, transition: 'transform 0.15s ease' }}>
              <path d="M2.5 4.25 6 7.75l3.5-3.5" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
          </button>
        )}
      </div>

      {!iconOnly && open && (
        <div style={{ margin: '2px 0 6px 26px', paddingLeft: 7, borderLeft: '1px solid rgba(255,255,255,0.14)', display: 'flex', flexDirection: 'column', gap: 2 }}>
          {pages.map(page => (
            <Link
              key={page.path}
              to={page.path}
              className="sb-page"
              aria-current={page === currentPage ? 'page' : undefined}
              onClick={() => { if (isMobile) closeMobile() }}
            >
              {page.label}
            </Link>
          ))}
        </div>
      )}

      {iconOnly && flyoutTop !== null && (
        <div className="sb-flyout" style={{ top: flyoutTop }}>
          <div style={{ padding: '6px 10px 8px', fontFamily: SANS, fontWeight: 600, fontSize: 11, letterSpacing: '0.08em', textTransform: 'uppercase', color: 'var(--dm-text-muted)' }}>{label}</div>
          {pages.map(page => (
            <Link key={page.path} to={page.path} className="sb-fly-page" aria-current={page === currentPage ? 'page' : undefined} onClick={() => setFlyoutTop(null)}>
              {page.label}
            </Link>
          ))}
        </div>
      )}
    </div>
  )
}
