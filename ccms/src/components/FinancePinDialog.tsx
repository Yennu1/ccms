import { useEffect, useRef, useState } from 'react'
import { useAuth } from '../contexts/AuthContext'
import type { PinState } from '../contexts/FinancePinContext'
import { formatCountdown } from '../lib/financeActivity'
import { supabase } from '../lib/supabase'

const FONT = "'IBM Plex Sans', system-ui, sans-serif"
const HEADING = "'Plus Jakarta Sans', system-ui, sans-serif"

/** create: a first PIN. enter: unlock 5 minutes. change: current, then a new one. */
export type PinDialogMode = 'create' | 'enter' | 'change'
/** send and code are only for a forgotten PIN: send the email, then type the code. */
type Step = 'current' | 'send' | 'code' | 'new' | 'repeat'

const RESEND_AFTER_MS = 60_000

interface Props {
  mode: PinDialogMode
  lockedSeconds: number
  /** Shows Forgot PIN?, which emails a code. */
  emailReset: boolean
  /** The new state when the PIN was right, or null when the person backed out. */
  onClose: (state: PinState | null) => void
}

const linkStyle: React.CSSProperties = { background: 'none', border: 'none', padding: '4px 8px', fontFamily: FONT, fontWeight: 600, fontSize: 12.5, color: '#4F6BED', cursor: 'pointer' }
const mainButton: React.CSSProperties = { display: 'block', width: '100%', height: 40, marginTop: 14, borderRadius: 8, border: 'none', background: '#4F6BED', fontFamily: FONT, fontWeight: 600, fontSize: 13.5, color: '#fff', cursor: 'pointer' }

export function FinancePinDialog({ mode, lockedSeconds, emailReset, onClose }: Props) {
  const { user } = useAuth()
  const firstStep: Step = mode === 'create' ? 'new' : 'current'
  const [step, setStep] = useState<Step>(firstStep)
  const [pin, setPin] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [lockedUntil, setLockedUntil] = useState(() => lockedSeconds > 0 ? Date.now() + lockedSeconds * 1000 : 0)
  const [now, setNow] = useState(() => Date.now())
  const [forgot, setForgot] = useState(false)
  const [code, setCode] = useState('')
  const [resendAt, setResendAt] = useState(0)
  const typed = useRef({ current: '', next: '' })
  const inputRef = useRef<HTMLInputElement>(null)

  const lockedFor = Math.max(0, Math.ceil((lockedUntil - now) / 1000))
  // A code from their email gets a locked-out person back in.
  const locked = lockedFor > 0 && !forgot
  const resendIn = Math.max(0, Math.ceil((resendAt - now) / 1000))

  useEffect(() => {
    if (!lockedUntil && !resendAt) return
    const timer = setInterval(() => setNow(Date.now()), 1000)
    return () => clearInterval(timer)
  }, [lockedUntil, resendAt])

  useEffect(() => {
    const before = document.activeElement as HTMLElement | null
    return () => before?.focus?.()
  }, [])

  useEffect(() => { if (!locked && !busy) inputRef.current?.focus() }, [locked, busy, step])

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return
      // This sits on top of other popups; Escape closes only this one.
      e.stopImmediatePropagation()
      if (!busy) onClose(null)
    }
    window.addEventListener('keydown', onKeyDown, true)
    return () => window.removeEventListener('keydown', onKeyDown, true)
  }, [busy, onClose])

  const restart = (to: Step, message: string) => { setPin(''); setStep(to); setError(message) }

  const sendCode = async () => {
    setBusy(true)
    setError('')
    const { error: failed } = await supabase.auth.reauthenticate()
    setBusy(false)
    if (failed) {
      setError(failed.code === 'over_email_send_rate_limit'
        ? 'Too many codes asked for. Wait a few minutes, then try again.'
        : `The email couldn't be sent. ${failed.message}`)
      return
    }
    setCode('')
    setNow(Date.now())
    setResendAt(Date.now() + RESEND_AFTER_MS)
    setStep('code')
  }

  /** What to do when the database turns the code down. */
  const codeRefused = (state: PinState) => {
    setCode('')
    if (state.code_expired || !state.tries_left) {
      setResendAt(0)
      restart('send', state.code_expired ? 'That code has expired. Send a new one.' : 'That was 5 wrong tries. Send a new code.')
    } else {
      restart('code', `Wrong code. ${state.tries_left} ${state.tries_left === 1 ? 'try' : 'tries'} left.`)
    }
  }

  const checkCode = async () => {
    setBusy(true)
    setError('')
    const { data, error: failed } = await supabase.rpc('reset_own_finance_pin', { p_code: code })
    setBusy(false)
    if (failed) { setError(failed.message); return }
    const state = data as PinState
    if (state.ok) restart('new', '')
    else codeRefused(state)
  }

  const submit = async (value: string) => {
    if (mode !== 'enter' || forgot) {
      if (step === 'current') { typed.current.current = value; restart('new', ''); return }
      if (step === 'new') { typed.current.next = value; restart('repeat', ''); return }
      if (value !== typed.current.next) { restart('new', "Those didn't match. Choose your new PIN again."); return }
    }
    setBusy(true)
    const { data, error: failed } = forgot
      ? await supabase.rpc('reset_own_finance_pin', { p_code: code, p_pin: value })
      : mode === 'enter'
      ? await supabase.rpc('verify_finance_pin', { p_pin: value })
      : await supabase.rpc('set_finance_pin', { p_pin: value, p_current: mode === 'change' ? typed.current.current : null })
    setBusy(false)
    if (failed) { restart(mode === 'enter' && !forgot ? 'current' : 'new', failed.message); return }
    const state = data as PinState
    if (state.ok) { onClose(state); return }
    if (forgot) { codeRefused(state); return }
    if (state.locked_seconds > 0) {
      setNow(Date.now())
      setLockedUntil(Date.now() + state.locked_seconds * 1000)
      restart(firstStep, '')
      return
    }
    restart(firstStep, `Wrong PIN. ${state.tries_left} ${state.tries_left === 1 ? 'try' : 'tries'} left.`)
  }

  const onType = (raw: string) => {
    const value = raw.replace(/\D/g, '').slice(0, 4)
    setPin(value)
    if (value) setError('')
    if (value.length === 4) void submit(value)
  }

  const title = locked ? 'PIN locked'
    : step === 'send' ? 'Reset your PIN'
    : step === 'code' ? 'Check your email'
    : step === 'repeat' ? 'Type it once more'
    : step === 'new' ? (mode === 'create' ? 'Create your finance PIN' : 'Choose a new PIN')
    : mode === 'change' ? 'Enter your current PIN' : 'Enter your PIN'
  const hint = step === 'new' && mode === 'create' ? "4 digits that only you know. You'll need it to edit or void an entry."
    : step === 'current' && mode === 'enter' ? 'Then you can edit and void for 5 minutes without it.' : ''
  const forgotLink = (
    <button type="button" onClick={() => { setForgot(true); restart('send', '') }} style={linkStyle}>Forgot PIN?</button>
  )
  const text: React.CSSProperties = { fontFamily: FONT, fontSize: 13, color: 'var(--dm-text-secondary)', lineHeight: 1.55, margin: 0 }

  return (
    <div
      data-pin-dialog
      onMouseDown={e => { if (e.target === e.currentTarget && !busy) onClose(null) }}
      style={{ position: 'fixed', inset: 0, zIndex: 1200, background: 'rgba(15, 21, 43, 0.35)', backdropFilter: 'blur(7px)', WebkitBackdropFilter: 'blur(7px)', display: 'grid', placeItems: 'center', padding: 16 }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="pin-title"
        style={{ width: 'min(360px, 100%)', boxSizing: 'border-box', textAlign: 'center', background: 'var(--dm-bg-card)', borderRadius: 14, border: '0.5px solid var(--dm-border)', padding: 24, boxShadow: '0 20px 60px rgba(0,0,0,0.22)' }}
      >
        <div style={{ width: 44, height: 44, borderRadius: '50%', margin: '0 auto 14px', display: 'grid', placeItems: 'center', background: locked ? '#FEE2E2' : '#E8ECF9', color: locked ? '#DC2626' : '#4F6BED' }}>
          <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <rect x="4" y="11" width="16" height="10" rx="2" /><path d="M8 11V7a4 4 0 0 1 8 0v4" />
          </svg>
        </div>
        <h2 id="pin-title" style={{ margin: '0 0 6px', fontFamily: HEADING, fontWeight: 700, fontSize: 17, color: 'var(--dm-text-ink)' }}>{title}</h2>

        {locked ? (
          <>
            <p style={text}>
              Too many wrong tries. Try again in <strong style={{ color: 'var(--dm-text-ink)', fontVariantNumeric: 'tabular-nums' }}>{formatCountdown(lockedFor)}</strong>. The others with finance access have been alerted.
            </p>
            {emailReset && <div style={{ marginTop: 10 }}>{forgotLink}</div>}
          </>
        ) : step === 'send' ? (
          <>
            <p style={text}>We'll send a code to <strong style={{ color: 'var(--dm-text-ink)', overflowWrap: 'anywhere' }}>{user?.email}</strong>. Type it here, then choose a new PIN.</p>
            <button type="button" autoFocus onClick={() => void sendCode()} disabled={busy} style={{ ...mainButton, opacity: busy ? 0.6 : 1 }}>{busy ? 'Sending' : 'Send the code'}</button>
            <div role="alert" style={{ ...text, fontSize: 12.5, color: '#DC2626', marginTop: error ? 10 : 0 }}>{error}</div>
          </>
        ) : step === 'code' ? (
          <form onSubmit={e => { e.preventDefault(); if (code) void checkCode() }}>
            <p style={text}>We sent a code to <strong style={{ color: 'var(--dm-text-ink)', overflowWrap: 'anywhere' }}>{user?.email}</strong>. It works for 10 minutes.</p>
            <input
              ref={inputRef}
              value={code}
              disabled={busy}
              onChange={e => { setCode(e.target.value.replace(/\D/g, '').slice(0, 10)); setError('') }}
              inputMode="numeric"
              autoComplete="one-time-code"
              aria-label="Code from the email"
              aria-describedby="pin-error"
              style={{ width: '100%', boxSizing: 'border-box', height: 50, marginTop: 16, borderRadius: 10, border: `1.5px solid ${error ? '#EF4444' : '#4F6BED'}`, background: 'var(--dm-bg-card)', color: 'var(--dm-text-ink)', fontFamily: "'IBM Plex Mono', monospace", fontSize: 22, letterSpacing: '0.2em', textAlign: 'center', outline: 'none' }}
            />
            <div id="pin-error" role="alert" style={{ ...text, fontSize: 12.5, color: '#DC2626', marginTop: error ? 8 : 0 }}>{error}</div>
            <button type="submit" disabled={busy || !code} style={{ ...mainButton, opacity: busy || !code ? 0.6 : 1 }}>{busy ? 'Checking' : 'Continue'}</button>
            <p style={{ ...text, fontSize: 12, marginTop: 12 }}>
              Not there? Check your spam folder{resendIn > 0 ? `, or send a new code in ${formatCountdown(resendIn)}.` : '.'}
            </p>
            {resendIn === 0 && <button type="button" onClick={() => void sendCode()} disabled={busy} style={linkStyle}>Send a new code</button>}
          </form>
        ) : (
          <>
            {hint && <p style={text}>{hint}</p>}
            <div style={{ position: 'relative', display: 'flex', justifyContent: 'center', gap: 10, margin: '18px 0 6px' }}>
              {[0, 1, 2, 3].map(i => (
                <span key={i} aria-hidden="true" style={{
                  width: 46, height: 54, borderRadius: 10, display: 'grid', placeItems: 'center', fontSize: 26,
                  color: 'var(--dm-text-ink)', background: 'var(--dm-bg-card)',
                  border: `1.5px solid ${error ? '#EF4444' : i === pin.length ? '#4F6BED' : 'var(--dm-border)'}`,
                }}>
                  {i < pin.length ? '•' : ''}
                </span>
              ))}
              <input
                ref={inputRef}
                value={pin}
                disabled={busy}
                onChange={e => onType(e.target.value)}
                inputMode="numeric"
                autoComplete="off"
                name="finance-code"
                aria-label={title}
                aria-describedby="pin-error"
                style={{ position: 'absolute', inset: 0, width: '100%', opacity: 0, fontSize: 16, border: 'none', cursor: 'pointer' }}
              />
            </div>
            <div id="pin-error" role="alert" style={{ fontFamily: FONT, fontSize: 12.5, color: '#DC2626', minHeight: 20 }}>{busy ? '' : error}</div>
            {step === 'current' && (emailReset ? forgotLink : (
              <p style={{ ...text, fontSize: 12 }}>
                Forgot it? {user?.role === 'super_admin' ? 'Another super admin' : 'Your super admin'} can reset it.
              </p>
            ))}
          </>
        )}
        <button
          type="button"
          onClick={() => onClose(null)}
          disabled={busy}
          style={{ marginTop: 18, height: 38, padding: '0 18px', borderRadius: 8, border: '0.5px solid var(--dm-border)', background: 'var(--dm-bg-card)', fontFamily: FONT, fontWeight: 600, fontSize: 13, color: 'var(--dm-text-body)', cursor: 'pointer' }}
        >
          {locked ? 'Close' : 'Cancel'}
        </button>
      </div>
    </div>
  )
}
