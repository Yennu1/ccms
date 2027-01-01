// Adapted from EasyUI's Interactive Area Chart (https://easyui.site), MIT License, Copyright (c) 2026 Suraj Maurya.
// The licence text is at the end of this file.
import { useEffect, useId, useMemo, useRef, useState } from 'react'
import { AnimatePresence, LazyMotion, animate, domAnimation, m, useMotionValue, useReducedMotion, useSpring, useTransform } from 'framer-motion'
import type { AnimationPlaybackControls } from 'framer-motion'
import { useMoney } from '../contexts/CurrencyContext'

export interface MonthlyGiving { month: string; total: number } // month is 'YYYY-MM'

interface Props {
  /** Oldest first, no gaps. The last one is the month we are in, so its giving isn't complete yet. */
  months: MonthlyGiving[]
  /** True while figures for another branch are on their way. */
  updating: boolean
}

const RANGES = ['3M', '6M', '12M', 'YTD'] as const
type Range = typeof RANGES[number]

const LINE = '#4F6BED'
const SANS = "'IBM Plex Sans', system-ui, sans-serif"
const DISPLAY = "'Plus Jakarta Sans', system-ui, sans-serif"
const RANGE_WIDTH = 50
const HEIGHT = 250
const PAD = { top: 50, right: 14, bottom: 28, left: 50 }
const TIP_WIDTH = 132
const BOTTOM = HEIGHT - PAD.bottom
const EASE = [0.77, 0, 0.175, 1] as const
// Every range is drawn with this many points, so that one shape can bend into another.
// 220 steps divide evenly for 3, 6 and 12 months, so each month sits exactly on the line.
const N = 221

const clamp = (v: number, min: number, max: number) => Math.min(Math.max(v, min), max)
const round = (n: number) => Math.round(n * 100) / 100
const yAt = (share: number) => PAD.top + (1 - share) * (BOTTOM - PAD.top)

function monthName(month: string, style: 'short' | 'long') {
  const [y, m] = month.split('-').map(Number)
  return new Date(y, m - 1, 1).toLocaleDateString('en', { month: style, year: style === 'short' ? '2-digit' : 'numeric' })
}

/** The months drawn for a range, up to and including the month we are in. */
function pickMonths(months: MonthlyGiving[], range: Range): MonthlyGiving[] {
  if (range === 'YTD') {
    const year = months[months.length - 1].month.slice(0, 5)
    return months.filter(m => m.month.startsWith(year))
  }
  return months.slice(-parseInt(range))
}

/** Starts at zero and ends on a round number above the highest month. */
function niceTicks(max: number): number[] {
  const raw = (max || 1) / 4
  const size = 10 ** Math.floor(Math.log10(raw))
  const step = [1, 2, 2.5, 5, 10].find(s => raw / size <= s)! * size
  const steps = Math.max(1, Math.ceil(max / step - 1e-9))
  return Array.from({ length: steps + 1 }, (_, i) => i * step)
}

/**
 * A smooth curve through the months that never goes above or below them, so a
 * quiet month after a busy one can't look like giving below zero.
 */
function smoothShares(values: number[], top: number): number[] {
  const n = values.length
  if (n < 2) return Array<number>(N).fill((values[0] ?? 0) / top)
  const rise = values.slice(1).map((v, i) => v - values[i])
  const slope = values.map((_, i) => {
    if (i === 0) return rise[0]
    if (i === n - 1) return rise[n - 2]
    const a = rise[i - 1], b = rise[i]
    return a * b <= 0 ? 0 : (2 * a * b) / (a + b)
  })
  return Array.from({ length: N }, (_, k) => {
    const at = (k / (N - 1)) * (n - 1)
    const i = Math.min(Math.floor(at), n - 2)
    const t = at - i
    const y = values[i] * (1 + 2 * t) * (1 - t) ** 2 + slope[i] * t * (1 - t) ** 2
      + values[i + 1] * t * t * (3 - 2 * t) + slope[i + 1] * t * t * (t - 1)
    return y / top
  })
}

export function GivingTrendChart({ months, updating }: Props) {
  const { formatMoney, formatMoneyAxis, formatMoneyWhole } = useMoney()
  const id = useId().replace(/:/g, '')
  const still = useReducedMotion()
  const [range, setRange] = useState<Range>('12M')
  const [pointed, setPointed] = useState<number | null>(null)
  const [width, setWidth] = useState(0)
  const box = useRef<HTMLDivElement>(null)

  const view = useMemo(() => {
    const rows = pickMonths(months, range).map(m => ({ month: m.month, total: Number(m.total) }))
    const ticks = niceTicks(Math.max(0, ...rows.map(r => r.total)))
    const top = ticks[ticks.length - 1]
    return { rows, ticks, top, shares: smoothShares(rows.map(r => r.total), top), empty: rows.every(r => r.total === 0) }
  }, [months, range])
  const { rows, ticks, top, shares, empty } = view
  const last = rows.length - 1
  const current = months[months.length - 1]

  // What is on screen is always somewhere between `from` and `to`.
  const from = useMotionValue(shares)
  const to = useMotionValue(shares)
  const morph = useMotionValue(1)
  const chartWidth = useMotionValue(0)
  const drawn = useMotionValue(still ? 1 : 0)
  const pointerX = useMotionValue(0)
  const markerX = useSpring(pointerX, { stiffness: 520, damping: 42, mass: 0.6 })

  const shareAt = (k: number) => from.get()[k] + (to.get()[k] - from.get()[k]) * morph.get()
  const innerWidth = (w: number) => Math.max(1, w - PAD.left - PAD.right)
  const curve = () => {
    const w = innerWidth(chartWidth.get())
    let d = ''
    for (let k = 0; k < N; k++) d += `${k ? 'L' : 'M'}${round(PAD.left + (k / (N - 1)) * w)} ${round(yAt(shareAt(k)))}`
    return d
  }
  const yOnCurve = (share: number) => {
    const at = clamp(share, 0, 1) * (N - 1)
    const i = Math.min(Math.floor(at), N - 2)
    return yAt(shareAt(i) + (shareAt(i + 1) - shareAt(i)) * (at - i))
  }

  // Each of these redraws by itself whenever a value it reads changes.
  const linePath = useTransform(curve)
  const areaPath = useTransform(() => `${curve()}L${round(PAD.left + innerWidth(chartWidth.get()))} ${BOTTOM}L${PAD.left} ${BOTTOM}Z`)
  const clipWidth = useTransform(() => drawn.get() >= 0.999 ? chartWidth.get() : PAD.left + innerWidth(chartWidth.get()) * drawn.get())
  const tipOfLineX = useTransform(() => PAD.left + innerWidth(chartWidth.get()) * drawn.get())
  const tipOfLineY = useTransform(() => yOnCurve(drawn.get()))
  const tipOfLineOpacity = useTransform(drawn, [0, 0.02, 0.96, 1], [0, 1, 1, 0])
  const markerY = useTransform(() => yOnCurve((markerX.get() - PAD.left) / innerWidth(chartWidth.get())))
  const labelX = useTransform(() => clamp(markerX.get() - TIP_WIDTH / 2, 0, Math.max(0, chartWidth.get() - TIP_WIDTH)))

  // Follow the card's width, and draw the line once the width is known.
  useEffect(() => {
    const el = box.current
    if (!el) return
    let drawing: AnimationPlaybackControls | undefined
    const observer = new ResizeObserver(([entry]) => {
      const w = Math.round(entry.contentRect.width)
      if (w <= 0) return
      setWidth(w)
      chartWidth.set(w)
      if (!drawing && drawn.get() < 1) drawing = animate(drawn, 1, { duration: 1.1, ease: EASE })
    })
    observer.observe(el)
    return () => { observer.disconnect(); drawing?.stop() }
  }, [chartWidth, drawn])

  // Another range or branch: bend from whatever is on screen now, even halfway through a change.
  useEffect(() => {
    if (to.get() === shares) return
    const part = morph.get()
    const a = from.get(), b = to.get()
    from.set(a.map((v, k) => v + (b[k] - v) * part))
    to.set(shares)
    morph.set(0)
    const bending = animate(morph, 1, { duration: still ? 0 : 0.55, ease: EASE })
    return () => bending.stop()
  }, [shares, still, from, to, morph])

  const xOf = (i: number) => PAD.left + (last > 0 ? i / last : 0.5) * innerWidth(width)
  const pointAt = (i: number) => {
    pointerX.set(xOf(i))
    if (pointed === null) markerX.jump(xOf(i)) // appear in place instead of sliding in from the left
    setPointed(i)
  }
  const followPointer = (e: React.PointerEvent<SVGRectElement>) => {
    const left = e.currentTarget.ownerSVGElement!.getBoundingClientRect().left
    pointAt(Math.round(clamp((e.clientX - left - PAD.left) / innerWidth(width), 0, 1) * last))
  }

  // With nothing pointed at, the heading is about the month we are in.
  const shown = pointed === null ? rows[last] : rows[Math.min(pointed, last)]
  const unfinished = shown.month === current.month
  // A month that has only just started always looks like a drop, so it gets no percentage.
  const before = unfinished ? undefined : months[months.findIndex(m => m.month === shown.month) - 1]
  const change = before && Number(before.total) > 0 ? (shown.total - Number(before.total)) / Number(before.total) * 100 : null

  // Name as many months as fit, evenly spaced, and always the latest one.
  const every = Math.max(1, Math.ceil(62 / (innerWidth(width) / Math.max(1, last))))
  const labelled = rows.map((_, i) => i).filter(i => (last - i) % every === 0)

  return (
    <LazyMotion features={domAnimation} strict>
      <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'flex-start', justifyContent: 'space-between', gap: 12, marginBottom: 8 }}>
        <div style={{ minWidth: 0 }}>
          <div style={{ fontFamily: DISPLAY, fontWeight: 600, fontSize: 14, color: 'var(--dm-text-ink)' }}>
            Giving Trend <span style={{ fontFamily: SANS, fontWeight: 400, fontSize: 11.5, color: 'var(--dm-text-muted)' }}>by the month each gift is for</span>
          </div>
          <div aria-live="polite">
            <div style={{ marginTop: 6, fontFamily: DISPLAY, fontWeight: 700, fontSize: 28, lineHeight: '34px', letterSpacing: '-0.02em', fontVariantNumeric: 'tabular-nums', color: 'var(--dm-text-ink)' }}>
              {formatMoneyWhole(shown.total)}
            </div>
            <div style={{ marginTop: 2, fontFamily: SANS, fontSize: 12.5, lineHeight: '18px', fontVariantNumeric: 'tabular-nums', color: 'var(--dm-text-secondary)' }}>
              {monthName(shown.month, 'long')}{unfinished && ', so far'}
              {change !== null && (
                <span style={{ marginLeft: 8, fontWeight: 600, color: change >= 0 ? 'var(--badge-active-fg)' : 'var(--badge-deceased-fg)' }}>
                  {change >= 0 ? '+' : ''}{change.toFixed(1)}% <span style={{ fontWeight: 400, color: 'var(--dm-text-secondary)' }}>from {monthName(before!.month, 'long').split(' ')[0]}</span>
                </span>
              )}
            </div>
          </div>
        </div>

        <div role="group" aria-label="Months to show" style={{ position: 'relative', display: 'flex', flexShrink: 0, padding: 3, borderRadius: 999, background: 'var(--dm-bg-muted)' }}>
          <span
            aria-hidden="true"
            style={{ position: 'absolute', top: 3, left: 3, width: RANGE_WIDTH, height: 28, borderRadius: 999, background: 'var(--dm-bg-card)', boxShadow: '0 1px 3px rgba(16,24,40,0.12)', transform: `translateX(${RANGES.indexOf(range) * RANGE_WIDTH}px)`, transition: still ? undefined : 'transform 0.3s cubic-bezier(0.3, 1.25, 0.5, 1)' }}
          />
          {RANGES.map(r => (
            <button
              key={r}
              type="button"
              aria-pressed={r === range}
              onClick={() => { setRange(r); setPointed(null) }}
              style={{ position: 'relative', width: RANGE_WIDTH, height: 28, padding: 0, border: 'none', borderRadius: 999, background: 'none', fontFamily: SANS, fontWeight: 600, fontSize: 12, color: r === range ? 'var(--dm-text-ink)' : 'var(--dm-text-secondary)', cursor: 'pointer' }}
            >
              {r}
            </button>
          ))}
        </div>
      </div>

      <div ref={box} style={{ position: 'relative', height: HEIGHT, opacity: updating ? 0.5 : 1, transition: 'opacity 0.15s ease' }}>
        {empty && (
          <div style={{ position: 'absolute', inset: 0, display: 'grid', placeItems: 'center', fontFamily: SANS, fontSize: 13, color: 'var(--dm-text-muted)' }}>No giving recorded for this timeframe</div>
        )}
        {width > 0 && !empty && (
          <>
            <svg
              width={width}
              height={HEIGHT}
              role="img"
              tabIndex={0}
              className="trend-chart"
              aria-label={`Giving from ${monthName(rows[0].month, 'long')} to ${monthName(rows[last].month, 'long')}. Use the left and right arrow keys to read each month.`}
              onKeyDown={e => {
                if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
                  e.preventDefault()
                  pointAt(pointed === null ? last : clamp(pointed + (e.key === 'ArrowRight' ? 1 : -1), 0, last))
                } else if (e.key === 'Escape') setPointed(null)
              }}
              onBlur={() => setPointed(null)}
              style={{ display: 'block', userSelect: 'none', fontFamily: SANS, fontSize: 11 }}
            >
              <defs>
                <linearGradient id={`${id}-fill`} x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor={LINE} stopOpacity={0.24} />
                  <stop offset="100%" stopColor={LINE} stopOpacity={0} />
                </linearGradient>
                <clipPath id={`${id}-clip`}><m.rect x={0} y={0} height={HEIGHT} width={clipWidth} /></clipPath>
              </defs>

              <AnimatePresence initial={false}>
                <m.g key={`${range} ${top}`} initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ duration: 0.2 }}>
                  {ticks.map(tick => (
                    <g key={tick}>
                      <line x1={PAD.left} x2={width - PAD.right} y1={yAt(tick / top)} y2={yAt(tick / top)} stroke="var(--dm-chart-grid)" />
                      <text x={PAD.left - 10} y={yAt(tick / top)} textAnchor="end" dominantBaseline="middle" fill="var(--dm-chart-tick)">{formatMoneyAxis(tick)}</text>
                    </g>
                  ))}
                  {labelled.map(i => (
                    <text key={i} x={xOf(i)} y={HEIGHT - 6} textAnchor={last === 0 ? 'middle' : i === 0 ? 'start' : i === last ? 'end' : 'middle'} fill="var(--dm-chart-tick)">{monthName(rows[i].month, 'short')}</text>
                  ))}
                </m.g>
              </AnimatePresence>

              {last > 0 ? (
                <>
                  <g clipPath={`url(#${id}-clip)`}>
                    <m.path d={areaPath} fill={`url(#${id}-fill)`} />
                    <m.path d={linePath} fill="none" stroke={LINE} strokeWidth={2.25} strokeLinecap="round" strokeLinejoin="round" />
                  </g>
                  <m.circle cx={tipOfLineX} cy={tipOfLineY} r={3.5} fill={LINE} style={{ opacity: tipOfLineOpacity }} />
                </>
              ) : <circle cx={xOf(0)} cy={yAt(rows[0].total / top)} r={4.5} fill={LINE} />}

              <m.g initial={false} animate={{ opacity: pointed === null ? 0 : 1 }} transition={{ duration: 0.15 }} pointerEvents="none">
                <m.line x1={markerX} x2={markerX} y1={PAD.top - 6} y2={BOTTOM} stroke={LINE} strokeOpacity={0.45} strokeDasharray="3 3" />
                <m.circle cx={markerX} cy={markerY} r={4.5} fill="var(--dm-bg-card)" stroke={LINE} strokeWidth={2} />
              </m.g>

              <rect
                width={width}
                height={HEIGHT}
                fill="transparent"
                style={{ touchAction: 'pan-y', cursor: 'crosshair' }}
                onPointerMove={followPointer}
                onPointerDown={followPointer}
                onPointerLeave={() => setPointed(null)}
              />
            </svg>

            <AnimatePresence>
              {pointed !== null && (
                <m.div
                  initial={{ opacity: 0 }}
                  animate={{ opacity: 1 }}
                  exit={{ opacity: 0 }}
                  transition={{ duration: 0.15 }}
                  style={{ x: labelX, position: 'absolute', top: 0, left: 0, width: TIP_WIDTH, padding: '5px 10px', borderRadius: 8, border: '0.5px solid var(--dm-border)', background: 'var(--dm-bg-card)', boxShadow: '0 2px 8px rgba(16,24,40,0.10)', fontFamily: SANS, pointerEvents: 'none' }}
                >
                  <div style={{ fontSize: 11, lineHeight: '15px', color: 'var(--dm-text-secondary)' }}>{monthName(shown.month, 'long')}</div>
                  <div style={{ fontSize: 13.5, lineHeight: '19px', fontWeight: 600, fontVariantNumeric: 'tabular-nums', color: 'var(--dm-text-ink)' }}>{formatMoney(shown.total)}</div>
                </m.div>
              )}
            </AnimatePresence>
          </>
        )}
      </div>
    </LazyMotion>
  )
}

/*
MIT License

Permission is hereby granted, free of charge, to any person obtaining a copy of this software and associated
documentation files (the "Software"), to deal in the Software without restriction, including without limitation the
rights to use, copy, modify, merge, publish, distribute, sublicense, and/or sell copies of the Software, and to permit
persons to whom the Software is furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all copies or substantial portions of the
Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR IMPLIED, INCLUDING BUT NOT LIMITED TO THE
WARRANTIES OF MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE AUTHORS OR
COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR
OTHERWISE, ARISING FROM, OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE SOFTWARE.
*/
