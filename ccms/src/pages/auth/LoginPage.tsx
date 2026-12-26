import { useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { useForm } from 'react-hook-form'
import { zodResolver } from '@hookform/resolvers/zod'
import { z } from 'zod'
import { toast } from 'sonner'
import { CalendarDays, ClipboardCheck, HandCoins, Users, UsersRound } from 'lucide-react'
import { supabase } from '../../lib/supabase'
import { useAuth } from '../../contexts/AuthContext'
import { ROLE_HOME_ROUTE } from '../../lib/constants'

const loginSchema = z.object({
  email: z.string().email('Enter a valid email'),
  password: z.string().min(6, 'Password must be at least 6 characters'),
})

type LoginForm = z.infer<typeof loginSchema>

function Spinner() {
  return (
    <svg width="16" height="16" viewBox="0 0 14 14" fill="none" style={{ animation: 'ccms-spin 0.7s linear infinite', flexShrink: 0 }}>
      <circle cx="7" cy="7" r="5.5" stroke="white" strokeWidth="1.5" strokeOpacity="0.3" />
      <path d="M12.5 7a5.5 5.5 0 0 0-5.5-5.5" stroke="white" strokeWidth="1.5" strokeLinecap="round" />
    </svg>
  )
}

function EyeIcon({ open }: { open: boolean }) {
  if (open) {
    return (
      <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round">
        <path d="M17.94 17.94A10 10 0 0 1 12 20C5 20 1 12 1 12a18.06 18.06 0 0 1 5.06-5.94M9.9 4.24A9 9 0 0 1 12 4c7 0 11 8 11 8a18.5 18.5 0 0 1-2.16 3.19" />
        <line x1="1" y1="1" x2="23" y2="23" />
      </svg>
    )
  }
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round">
      <path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z" />
      <circle cx="12" cy="12" r="3" />
    </svg>
  )
}

// Features circling the Centry mark on phones, spread evenly around the orbit
const ORBIT_FEATURES = [
  { icon: Users, warm: false },
  { icon: HandCoins, warm: true },
  { icon: CalendarDays, warm: false },
  { icon: UsersRound, warm: true },
  { icon: ClipboardCheck, warm: false },
]

function FeatureOrbit() {
  return (
    <div className="orbit" aria-hidden="true">
      <div className="orbit-ring orbit-ring--outer" />
      <div className="orbit-ring" />
      <div className="orbit-items">
        {ORBIT_FEATURES.map(({ icon: Icon, warm }, i) => (
          <span key={i} className={`orbit-chip${warm ? ' orbit-chip--warm' : ''}`}
            style={{ '--angle': `${18 + (i * 360) / ORBIT_FEATURES.length}deg` } as React.CSSProperties}>
            <Icon size={20} strokeWidth={2} />
          </span>
        ))}
      </div>
      <div className="orbit-core"><img src="/centry-logo-white.png" alt="" /></div>
    </div>
  )
}

function GoogleIcon() {
  return (
    <svg width="20" height="20" viewBox="0 0 18 18" xmlns="http://www.w3.org/2000/svg">
      <path d="M17.64 9.2c0-.637-.057-1.251-.164-1.84H9v3.481h4.844c-.209 1.125-.843 2.078-1.796 2.717v2.258h2.908c1.702-1.567 2.684-3.874 2.684-6.615z" fill="#4285F4"/>
      <path d="M9 18c2.43 0 4.467-.806 5.956-2.18l-2.908-2.259c-.806.54-1.837.86-3.048.86-2.344 0-4.328-1.584-5.036-3.711H.957v2.332A8.997 8.997 0 009 18z" fill="#34A853"/>
      <path d="M3.964 10.71c-.18-.54-.282-1.117-.282-1.71s.102-1.17.282-1.71V4.958H.957A8.996 8.996 0 000 9c0 1.452.348 2.827.957 4.042l3.007-2.332z" fill="#FBBC05"/>
      <path d="M9 3.58c1.321 0 2.508.454 3.44 1.345l2.582-2.58C13.463.891 11.426 0 9 0A8.997 8.997 0 00.957 4.958L3.964 7.29C4.672 5.163 6.656 3.58 9 3.58z" fill="#EA4335"/>
    </svg>
  )
}

export function LoginPage() {
  const navigate = useNavigate()
  const { user, loading: authLoading } = useAuth()

  useEffect(() => {
    if (!authLoading && user) {
      navigate(ROLE_HOME_ROUTE[user.role] ?? '/dashboard', { replace: true })
    }
  }, [user, authLoading, navigate])

  const [error, setError] = useState<string | null>(null)
  const [isLoading, setIsLoading] = useState(false)
  const [showPassword, setShowPassword] = useState(false)
  const [mode, setMode] = useState<'login' | 'signup' | 'forgot'>('login')
  const [resetEmail, setResetEmail] = useState('')
  const [resetSending, setResetSending] = useState(false)
  const [resetSent, setResetSent] = useState(false)

  const [signUpEmail, setSignUpEmail] = useState('')
  const [signUpPassword, setSignUpPassword] = useState('')
  const [signUpConfirm, setSignUpConfirm] = useState('')
  const [signUpLoading, setSignUpLoading] = useState(false)
  const [signUpError, setSignUpError] = useState<string | null>(null)
  const [signUpSuccess, setSignUpSuccess] = useState(false)
  const [showSignUpPassword, setShowSignUpPassword] = useState(false)

  const { register, handleSubmit, formState: { errors } } = useForm<LoginForm>({
    resolver: zodResolver(loginSchema),
  })

  if (authLoading) {
    return (
      <div style={{ display: 'flex', height: '100vh', alignItems: 'center', justifyContent: 'center', background: '#fff' }}>
        <div style={{ width: 32, height: 32, borderRadius: '50%', border: '3px solid #1B2352', borderTopColor: '#4F6BED', animation: 'spin 0.8s linear infinite' }} />
        <style>{`@keyframes spin { to { transform: rotate(360deg) } }`}</style>
      </div>
    )
  }

  const onSubmit = async (data: LoginForm) => {
    setIsLoading(true)
    setError(null)
    try {
      Object.keys(localStorage).forEach(key => { if (key.startsWith('sb-')) localStorage.removeItem(key) })
      const { error } = await supabase.auth.signInWithPassword({ email: data.email, password: data.password })
      if (error) { setError(error.message) } else { navigate('/') }
    } catch { setError('Something went wrong. Please try again.') }
    finally { setIsLoading(false) }
  }

  const handlePasswordReset = async () => {
    if (!resetEmail.trim()) return
    setResetSending(true)
    const { error } = await supabase.auth.resetPasswordForEmail(resetEmail.trim(), {
      redirectTo: 'https://ccms-inky.vercel.app/accept-invite',
    })
    setResetSending(false)
    if (error) { toast.error(error.message); return }
    setResetSent(true)
  }

  const handleSignUp = async (e: React.FormEvent) => {
    e.preventDefault()
    setSignUpError(null)
    if (!signUpEmail.trim()) { setSignUpError('Email is required'); return }
    if (signUpPassword.length < 6) { setSignUpError('Password must be at least 6 characters'); return }
    if (signUpPassword !== signUpConfirm) { setSignUpError('Passwords do not match'); return }
    setSignUpLoading(true)
    const { error } = await supabase.auth.signUp({
      email: signUpEmail.trim(), password: signUpPassword,
      options: { emailRedirectTo: `${window.location.origin}/` },
    })
    setSignUpLoading(false)
    if (error) { setSignUpError(error.message) } else { setSignUpSuccess(true) }
  }

  const handleGoogleSignIn = async () => {
    const { error } = await supabase.auth.signInWithOAuth({
      provider: 'google',
      options: { redirectTo: `${window.location.origin}/` },
    })
    if (error) toast.error(error.message)
  }

  return (
    <>
      <style>{`
        @import url('https://fonts.googleapis.com/css2?family=Boldonse&family=Plus+Jakarta+Sans:wght@400;500;600;700&family=IBM+Plex+Sans:wght@400;500;600&display=swap');
        @keyframes ccms-spin { to { transform: rotate(360deg); } }
        @keyframes ccms-fade-up {
          from { opacity: 0; transform: translateY(10px); }
          to { opacity: 1; transform: translateY(0); }
        }
        @property --orbit-turn { syntax: '<angle>'; inherits: true; initial-value: 0deg; }
        @keyframes orbit-turn { to { --orbit-turn: 360deg; } }
        @property --orbit-reach { syntax: '<number>'; inherits: true; initial-value: 1; }
        @keyframes orbit-sprout { from { --orbit-reach: 0; opacity: 0; } }
        .ccms-reveal { opacity: 0; animation: ccms-fade-up 0.5s cubic-bezier(0.16,1,0.3,1) forwards; }

        .login-root {
          position: fixed; inset: 0;
          display: flex; align-items: stretch;
          background: #fff;
          font-family: 'IBM Plex Sans', system-ui, sans-serif;
        }

        .login-hero {
          flex: 1.05;
          background: linear-gradient(160deg, #0a1030 0%, #121a4a 22%, #1e2e78 44%, #2d47b0 64%, #3f5fd4 82%, #4F6BED 100%);
          border-radius: 16px;
          margin: 8px;
          display: flex;
          flex-direction: column;
          padding: 32px 36px;
          position: relative;
          overflow: hidden;
        }
        .login-hero::before {
          content: ''; position: absolute; top: -20%; right: -10%;
          width: 70%; height: 70%;
          background: radial-gradient(circle, rgba(120,160,255,0.25) 0%, transparent 70%);
          pointer-events: none;
        }
        .login-hero::after {
          content: ''; position: absolute; bottom: 10%; left: 20%;
          width: 50%; height: 40%;
          background: radial-gradient(circle, rgba(79,107,237,0.2) 0%, transparent 70%);
          pointer-events: none;
        }

        .hero-logo {
          display: flex; align-items: center; gap: 10px;
          position: relative; z-index: 1;
        }
        .hero-logo-img {
          width: 34px; height: 34px; object-fit: contain;
          display: block;
        }
        .hero-logo-name {
          font-family: 'Plus Jakarta Sans', sans-serif;
          font-weight: 600; font-size: 18px; color: #fff;
        }

        .hero-center {
          flex: 1; display: flex; flex-direction: column;
          justify-content: center; position: relative; z-index: 1;
        }
        .hero-center h1 {
          font-family: 'Boldonse', 'Plus Jakarta Sans', sans-serif;
          font-weight: 400; font-size: 28px; color: #fff;
          line-height: 1.4; margin: 0; letter-spacing: -0.01em;
        }
        .hero-phrase-faded {
          display: block;
          margin-top: 10px;
          font-style: italic;
          color: rgba(255,255,255,0.68);
        }
        .hero-center p {
          font-size: 15px; color: rgba(255,255,255,0.5);
          margin: 14px 0 0; line-height: 1.5;
        }

        .login-form-side {
          flex: 0.95;
          display: flex;
          padding: 40px 48px;
          overflow-y: auto;
        }
        /* Auto margins centre the form without cutting off its top when it is taller than the screen */
        .login-form-wrap { width: 100%; max-width: 420px; margin: auto; }

        .form-heading {
          font-family: 'Plus Jakarta Sans', sans-serif;
          font-weight: 700; font-size: 28px; color: #111;
          margin: 0 0 6px; text-align: center;
          letter-spacing: -0.02em;
        }
        .form-sub {
          font-size: 15px; color: #888;
          margin: 0 0 32px; text-align: center;
        }

        .field-group { margin-bottom: 18px; }
        .field-label {
          display: block; font-size: 14px; font-weight: 500;
          color: #333; margin-bottom: 7px;
        }
        .field-input {
          width: 100%; height: 48px; border-radius: 10px;
          border: 1.5px solid #e0e0e0; background: #fafafa;
          padding: 0 16px; font-size: 15px; color: #111;
          box-sizing: border-box; outline: none;
          font-family: 'IBM Plex Sans', system-ui, sans-serif;
          transition: border-color 0.15s, box-shadow 0.15s;
        }
        .field-input::placeholder { color: #bbb; }
        .field-input:focus { border-color: #4F6BED; box-shadow: 0 0 0 3px rgba(79,107,237,0.1); }
        .field-input.has-error { border-color: #EF4444; }
        .field-input.has-error:focus { box-shadow: 0 0 0 3px rgba(239,68,68,0.1); }
        .field-input--pw { padding-right: 48px; }

        .pw-toggle {
          position: absolute; right: 14px; top: 50%; transform: translateY(-50%);
          background: none; border: none; cursor: pointer; padding: 0;
          color: #bbb; display: flex; align-items: center; transition: color 0.15s;
        }
        .pw-toggle:hover { color: #4F6BED; }

        .continue-btn {
          width: 100%; height: 50px; border-radius: 10px; border: none;
          background: #4F6BED; color: #fff; font-size: 16px; font-weight: 600;
          cursor: pointer; display: flex; align-items: center;
          justify-content: center; gap: 8px; margin-top: 6px;
          font-family: 'IBM Plex Sans', system-ui, sans-serif;
          transition: background 0.15s;
        }
        .continue-btn:hover:not(:disabled) { background: #3D59D8; }
        .continue-btn:disabled { opacity: 0.7; cursor: not-allowed; }

        .signup-link {
          text-align: center; margin-top: 20px;
          font-size: 14px; color: #888;
        }
        .signup-link a { color: #4F6BED; font-weight: 500; text-decoration: none; cursor: pointer; }
        .signup-link a:hover { text-decoration: underline; }

        .divider-row { display: flex; align-items: center; gap: 14px; margin: 22px 0; }
        .divider-line { flex: 1; height: 1px; background: #eee; }
        .divider-text { font-size: 13px; color: #bbb; }

        .google-btn {
          width: 100%; height: 50px; border-radius: 10px;
          border: 1.5px solid #e0e0e0; background: #fff;
          display: flex; align-items: center; justify-content: center;
          gap: 10px; cursor: pointer; font-size: 15px; font-weight: 500;
          color: #111; font-family: 'IBM Plex Sans', system-ui, sans-serif;
          transition: background 0.12s, border-color 0.12s;
        }
        .google-btn:hover { background: #f8f8f8; border-color: #ccc; }

        .terms-text {
          text-align: center; margin-top: 20px;
          font-size: 12px; color: #aaa; line-height: 1.6;
        }
        .terms-text a { color: #888; text-decoration: underline; }

        .error-banner {
          border-radius: 10px; background: #FEF2F2;
          border: 1px solid #FECACA; padding: 12px 14px;
          font-size: 14px; color: #991B1B; margin-bottom: 6px;
        }

        .forgot-link { font-size: 13px; color: #4F6BED; text-decoration: none; cursor: pointer; }
        .forgot-link:hover { text-decoration: underline; }

        .back-link {
          display: block; text-align: center; margin-top: 20px;
          font-size: 14px; color: #4F6BED; text-decoration: none; cursor: pointer;
        }
        .back-link:hover { text-decoration: underline; }

        .orbit { display: none; }

        /* Phones and tablets: a light page with Centry's features orbiting the mark above the form card */
        @media (max-width: 900px) {
          .login-root {
            position: relative; inset: auto;
            flex-direction: column;
            min-height: 100vh; min-height: 100dvh;
            background:
              radial-gradient(100% 380px at 50% 0%, rgba(79,107,237,0.26) 0%, rgba(79,107,237,0) 100%),
              radial-gradient(80% 420px at 0% 62%, rgba(79,107,237,0.12) 0%, rgba(79,107,237,0) 100%),
              radial-gradient(90% 420px at 100% 40%, rgba(255,205,140,0.28) 0%, rgba(255,205,140,0) 100%),
              #FDFCFA;
          }
          .login-hero {
            flex: none; margin: 0; align-items: center; text-align: center;
            border-radius: 0; padding: 20px 16px 26px; background: none;
          }
          .login-hero::before, .login-hero::after { content: none; }
          .hero-logo-img { display: none; }
          .hero-logo-name { font-size: 19px; font-weight: 700; color: #1B2352; letter-spacing: -0.02em; }
          .hero-center { flex: none; margin-top: 10px; }
          .hero-center h1 { color: #1B2352; font-size: 30px; }
          .hero-phrase-faded {
            width: fit-content; margin: 4px auto 0; padding: 0 12px; border-radius: 12px;
            font-style: normal; color: #4F6BED;
            background: linear-gradient(90deg, rgba(79,107,237,0.18) 0%, rgba(255,196,120,0.38) 100%);
          }
          .hero-center p { display: none; }

          .orbit {
            --rx: min(37vw, 190px); --ry: 68px;
            display: block; position: relative; flex: none;
            width: 100%; height: 186px;
          }
          .orbit-ring {
            position: absolute; left: 50%; top: 50%;
            width: calc(var(--rx) * 2); height: calc(var(--ry) * 2);
            transform: translate(-50%, -50%);
            border: 1.5px solid rgba(79,107,237,0.26); border-radius: 50%;
          }
          .orbit-ring--outer {
            width: calc(var(--rx) * 2.6); height: calc(var(--ry) * 2.6);
            border-color: rgba(79,107,237,0.12);
          }
          .orbit-core {
            position: absolute; left: 50%; top: 50%;
            width: 74px; height: 74px; margin: -37px 0 0 -37px; border-radius: 50%;
            display: flex; align-items: center; justify-content: center;
            background:
              radial-gradient(70% 50% at 50% 8%, rgba(255,255,255,0.6) 0%, rgba(255,255,255,0) 100%),
              linear-gradient(165deg, #7B93F5 0%, #4F6BED 45%, #2F49C4 100%);
            box-shadow:
              inset 0 1px 0 rgba(255,255,255,0.6), 0 0 0 7px rgba(255,255,255,0.55),
              0 16px 32px -8px rgba(47,73,196,0.6);
          }
          .orbit-core img { width: 54px; height: 54px; object-fit: contain; }
          /* The features sprout out of the mark, then keep circling it */
          .orbit-items {
            position: absolute; left: 50%; top: 50%;
          }
          .orbit-chip {
            position: absolute; width: 44px; height: 44px; margin: -22px 0 0 -22px;
            display: flex; align-items: center; justify-content: center;
            border-radius: 14px; background: #fff; color: #4F6BED;
            box-shadow: 0 1px 2px rgba(27,35,82,0.08), 0 10px 22px -6px rgba(27,35,82,0.24);
            transform: translate(
              calc(cos(var(--angle) + var(--orbit-turn, 0deg)) * var(--rx) * var(--orbit-reach, 1)),
              calc(sin(var(--angle) + var(--orbit-turn, 0deg)) * var(--ry) * var(--orbit-reach, 1)));
            animation: orbit-sprout 1s cubic-bezier(0.16,1,0.3,1) 0.2s backwards, orbit-turn 48s linear infinite;
          }
          .orbit-chip--warm { color: #A87632; }

          .login-form-side {
            flex: none; overflow: visible; position: relative; z-index: 1;
            padding: 0 24px 40px;
          }
          .login-form-wrap {
            box-sizing: border-box; max-width: 460px; margin: 0 auto;
            padding: 32px 28px 28px; border-radius: 28px; background: #fff;
            box-shadow: 0 1px 2px rgba(27,35,82,0.06), 0 20px 48px -12px rgba(27,35,82,0.22);
          }
          .form-heading { color: #1B2352; }
          .form-sub { color: #667085; margin-bottom: 26px; }
          .field-label { color: #1B2352; }
          /* iOS zooms the page when a focused field is smaller than 16px */
          .field-input {
            height: 52px; font-size: 16px; border-radius: 14px;
            background: #F6F7FC; border-color: #E3E7F5;
          }
          .field-input:focus { background: #fff; }
          .field-input::placeholder { color: #8A91A8; }
          .pw-toggle { right: 4px; width: 44px; height: 44px; justify-content: center; color: #7A829C; }
          .continue-btn {
            height: 54px; border-radius: 999px; margin-top: 4px;
            background: linear-gradient(180deg, #6480F6 0%, #4F6BED 48%, #4360E4 100%);
            box-shadow: inset 0 1px 0 rgba(255,255,255,0.4), 0 10px 22px -8px rgba(79,107,237,0.65);
            transition: transform 0.12s;
          }
          .continue-btn:hover:not(:disabled) { background: linear-gradient(180deg, #6480F6 0%, #4F6BED 48%, #4360E4 100%); }
          .continue-btn:active:not(:disabled), .google-btn:active { transform: scale(0.98); }
          .continue-btn:disabled { box-shadow: none; }
          .google-btn { height: 52px; border-radius: 999px; border-color: #E3E7F5; transition: transform 0.12s; }
          .signup-link, .terms-text { color: #667085; }
          .terms-text a { color: #4A5270; }
          .divider-row { margin: 18px 0; }
          .divider-line { background: #E8ECF9; }
          .divider-text { color: #7A829C; }
          .forgot-link, .signup-link a { display: inline-block; padding: 12px 0; margin: -12px 0; }
          .back-link { padding: 12px 0; margin-top: 8px; }
        }
        @media (max-width: 480px) {
          .login-hero { padding: 18px 12px 22px; }
          .hero-center h1 { font-size: clamp(18px, 6vw, 26px); }
          .hero-phrase-faded { padding: 0 10px; }
          .login-form-side { padding: 0 14px 28px; }
          .login-form-wrap { padding: 28px 20px 24px; border-radius: 26px; }
          .form-heading { font-size: 25px; }
          .form-sub { font-size: 14px; margin-bottom: 22px; }
        }
        /* A phone on its side has no height to spare for the orbit */
        @media (min-width: 560px) and (max-width: 900px) and (max-height: 480px) {
          .orbit { display: none; }
        }
        @media (prefers-reduced-motion: reduce) {
          .orbit-chip { animation: none; }
        }
      `}</style>

      <div className="login-root">
        <div className="login-hero">
          <div className="hero-logo">
            <img src="/centry-logo-white.png" alt="Centry" className="hero-logo-img" />
            <span className="hero-logo-name">Centry</span>
          </div>

          <FeatureOrbit />

          <div className="hero-center">
            <h1 className="ccms-reveal" style={{ animationDelay: '100ms' }}>
              Manage your Church,
              <span className="hero-phrase-faded">Not your spreadsheets.</span>
            </h1>
            <p className="ccms-reveal" style={{ animationDelay: '200ms' }}>
              The all-in-one platform for modern church administration.
            </p>
          </div>
        </div>

        <div className="login-form-side">
          <div className="login-form-wrap">

            {mode === 'login' && (
              <>
                <h2 className="form-heading ccms-reveal" style={{ animationDelay: '150ms' }}>Welcome back</h2>
                <p className="form-sub ccms-reveal" style={{ animationDelay: '200ms' }}>Sign in to your church workspace</p>

                <form onSubmit={handleSubmit(onSubmit)}>
                  <div className="field-group ccms-reveal" style={{ animationDelay: '250ms' }}>
                    <label className="field-label" htmlFor="email">Email address</label>
                    <input id="email" type="email" placeholder="name@example.com"
                      className={`field-input${errors.email ? ' has-error' : ''}`} {...register('email')} />
                    {errors.email && <p style={{ fontSize: 13, color: '#EF4444', margin: '5px 0 0' }}>{errors.email.message}</p>}
                  </div>

                  <div className="field-group ccms-reveal" style={{ animationDelay: '300ms' }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 7 }}>
                      <label className="field-label" htmlFor="password" style={{ marginBottom: 0 }}>Password</label>
                      <a href="#" className="forgot-link" onClick={(e) => { e.preventDefault(); setMode('forgot') }}>Forgot password?</a>
                    </div>
                    <div style={{ position: 'relative' }}>
                      <input id="password" type={showPassword ? 'text' : 'password'} placeholder="Enter your password"
                        className={`field-input field-input--pw${errors.password ? ' has-error' : ''}`} {...register('password')} />
                      <button type="button" className="pw-toggle" onClick={() => setShowPassword(v => !v)}
                        aria-label={showPassword ? 'Hide password' : 'Show password'}><EyeIcon open={showPassword} /></button>
                    </div>
                    {errors.password && <p style={{ fontSize: 13, color: '#EF4444', margin: '5px 0 0' }}>{errors.password.message}</p>}
                  </div>

                  {error && <div className="error-banner ccms-reveal">{error}</div>}

                  <div className="ccms-reveal" style={{ animationDelay: '350ms' }}>
                    <button type="submit" className="continue-btn" disabled={isLoading}>
                      {isLoading ? <><Spinner /> Signing in...</> : 'Continue'}
                    </button>
                  </div>
                </form>

                <div className="signup-link ccms-reveal" style={{ animationDelay: '400ms' }}>
                  Don't have an account yet? <a href="#" onClick={(e) => { e.preventDefault(); setMode('signup'); setError(null) }}>Sign up</a>
                </div>

                <div className="divider-row ccms-reveal" style={{ animationDelay: '430ms' }}>
                  <div className="divider-line" /><span className="divider-text">Or</span><div className="divider-line" />
                </div>

                <div className="ccms-reveal" style={{ animationDelay: '460ms' }}>
                  <button type="button" className="google-btn" onClick={handleGoogleSignIn}>
                    <GoogleIcon /> Sign in with Google
                  </button>
                </div>

                <div className="terms-text ccms-reveal" style={{ animationDelay: '490ms' }}>
                  By signing in, I confirm that I have carefully read and agree to the{' '}
                  <a href="/privacy" onClick={(e) => { e.preventDefault() }}>Privacy Policy</a> and{' '}
                  <a href="/terms" onClick={(e) => { e.preventDefault() }}>Terms of Service</a>.
                </div>
              </>
            )}

            {mode === 'signup' && !signUpSuccess && (
              <>
                <h2 className="form-heading ccms-reveal" style={{ animationDelay: '150ms' }}>Create an account</h2>
                <p className="form-sub ccms-reveal" style={{ animationDelay: '200ms' }}>Sign up to get started with Centry</p>

                <form onSubmit={handleSignUp}>
                  <div className="field-group ccms-reveal" style={{ animationDelay: '250ms' }}>
                    <label className="field-label" htmlFor="signup-email">Email address</label>
                    <input id="signup-email" type="email" placeholder="name@example.com" className="field-input"
                      value={signUpEmail} onChange={e => setSignUpEmail(e.target.value)} />
                  </div>

                  <div className="field-group ccms-reveal" style={{ animationDelay: '300ms' }}>
                    <label className="field-label" htmlFor="signup-password">Password</label>
                    <div style={{ position: 'relative' }}>
                      <input id="signup-password" type={showSignUpPassword ? 'text' : 'password'}
                        placeholder="At least 6 characters" className="field-input field-input--pw"
                        value={signUpPassword} onChange={e => setSignUpPassword(e.target.value)} />
                      <button type="button" className="pw-toggle" onClick={() => setShowSignUpPassword(v => !v)}
                        aria-label={showSignUpPassword ? 'Hide password' : 'Show password'}><EyeIcon open={showSignUpPassword} /></button>
                    </div>
                  </div>

                  <div className="field-group ccms-reveal" style={{ animationDelay: '350ms' }}>
                    <label className="field-label" htmlFor="signup-confirm">Confirm password</label>
                    <input id="signup-confirm" type="password" placeholder="Re-enter your password" className="field-input"
                      value={signUpConfirm} onChange={e => setSignUpConfirm(e.target.value)} />
                  </div>

                  {signUpError && <div className="error-banner ccms-reveal">{signUpError}</div>}

                  <div className="ccms-reveal" style={{ animationDelay: '400ms' }}>
                    <button type="submit" className="continue-btn" disabled={signUpLoading}>
                      {signUpLoading ? <><Spinner /> Creating account...</> : 'Sign up'}
                    </button>
                  </div>
                </form>

                <div className="signup-link ccms-reveal" style={{ animationDelay: '430ms' }}>
                  Already have an account? <a href="#" onClick={(e) => { e.preventDefault(); setMode('login'); setSignUpError(null) }}>Sign in</a>
                </div>

                <div className="divider-row ccms-reveal" style={{ animationDelay: '460ms' }}>
                  <div className="divider-line" /><span className="divider-text">Or</span><div className="divider-line" />
                </div>

                <div className="ccms-reveal" style={{ animationDelay: '490ms' }}>
                  <button type="button" className="google-btn" onClick={handleGoogleSignIn}>
                    <GoogleIcon /> Sign up with Google
                  </button>
                </div>

                <div className="terms-text ccms-reveal" style={{ animationDelay: '520ms' }}>
                  By signing up, I confirm that I have carefully read and agree to the{' '}
                  <a href="/privacy" onClick={(e) => { e.preventDefault() }}>Privacy Policy</a> and{' '}
                  <a href="/terms" onClick={(e) => { e.preventDefault() }}>Terms of Service</a>.
                </div>
              </>
            )}

            {mode === 'signup' && signUpSuccess && (
              <div className="ccms-reveal" style={{ textAlign: 'center', padding: '24px 0' }}>
                <div style={{
                  width: 56, height: 56, borderRadius: '50%', background: '#E8ECF9',
                  display: 'flex', alignItems: 'center', justifyContent: 'center', margin: '0 auto 18px',
                }}>
                  <svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="#4F6BED" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                    <path d="M22 12h-4l-3 9L9 3l-3 9H2" />
                  </svg>
                </div>
                <p style={{ fontSize: 16, color: '#111', margin: '0 0 6px', fontWeight: 500 }}>Check your email</p>
                <p style={{ fontSize: 14, color: '#888', margin: 0 }}>
                  We sent a verification link to <strong>{signUpEmail}</strong>. Click it to activate your account.
                </p>
                <a href="#" className="back-link" onClick={(e) => { e.preventDefault(); setMode('login'); setSignUpSuccess(false) }}>
                  Back to sign in
                </a>
              </div>
            )}

            {mode === 'forgot' && (
              <>
                <h2 className="form-heading ccms-reveal" style={{ animationDelay: '150ms' }}>Reset your password</h2>
                <p className="form-sub ccms-reveal" style={{ animationDelay: '200ms' }}>We'll send you a link to reset it</p>

                {!resetSent ? (
                  <>
                    <div className="field-group ccms-reveal" style={{ animationDelay: '250ms' }}>
                      <label className="field-label" htmlFor="reset-email">Email address</label>
                      <input id="reset-email" type="email" placeholder="Enter your account email" className="field-input"
                        value={resetEmail} onChange={e => setResetEmail(e.target.value)} />
                    </div>
                    <div className="ccms-reveal" style={{ animationDelay: '300ms' }}>
                      <button type="button" className="continue-btn" onClick={handlePasswordReset}
                        disabled={resetSending || !resetEmail.trim()}>
                        {resetSending ? <><Spinner /> Sending...</> : 'Send reset link'}
                      </button>
                    </div>
                  </>
                ) : (
                  <div className="ccms-reveal" style={{ textAlign: 'center', padding: '12px 0' }}>
                    <p style={{ fontSize: 15, color: '#111', margin: 0 }}>
                      Check <strong>{resetEmail}</strong> for a link to reset your password.
                    </p>
                  </div>
                )}

                <a href="#" className="back-link" onClick={(e) => { e.preventDefault(); setMode('login'); setResetSent(false); setResetEmail('') }}>
                  ← Back to sign in
                </a>
              </>
            )}

          </div>
        </div>
      </div>
    </>
  )
}
