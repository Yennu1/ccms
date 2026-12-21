import { useState, useEffect, useRef } from 'react'
import { Navigate } from 'react-router-dom'
import { supabase } from '../../lib/supabase'
import { useAuth } from '../../contexts/AuthContext'
import { toast } from 'sonner'
import { ChevronDown, Users } from 'lucide-react'
import { CURRENCIES, DEFAULT_CURRENCY, currencyForCountry } from '../../lib/currency'
import 'flag-icons/css/flag-icons.min.css'

const CHURCH_ROLES = [
  'Senior Pastor',
  'Associate Pastor',
  'Administrator',
  'Secretary',
  'Treasurer',
  'Worship Leader',
  'Youth Leader',
  'Deacon / Elder',
  'Other',
]

const DENOMINATIONS = [
  'Pentecostal',
  'Charismatic',
  'Baptist',
  'Methodist',
  'Presbyterian',
  'Catholic',
  'Anglican',
  'Seventh-day Adventist',
  'Assemblies of God',
  'Non-denominational',
  'Other',
]

const CHURCH_SIZES = [
  '1 – 50',
  '51 – 100',
  '101 – 250',
  '251 – 500',
  '500 – 1,000',
  '1,000+',
]

interface PhoneCountry {
  code: string
  name: string
  dial: string
  maxDigits: number
  format: string
}

const PHONE_COUNTRIES: PhoneCountry[] = [
  { code: 'GH', name: 'Ghana', dial: '+233', maxDigits: 9, format: '## ### ####' },
  { code: 'NG', name: 'Nigeria', dial: '+234', maxDigits: 10, format: '### ### ####' },
  { code: 'KE', name: 'Kenya', dial: '+254', maxDigits: 9, format: '### ### ###' },
  { code: 'ZA', name: 'South Africa', dial: '+27', maxDigits: 9, format: '## ### ####' },
  { code: 'GB', name: 'United Kingdom', dial: '+44', maxDigits: 10, format: '#### ### ###' },
  { code: 'US', name: 'United States', dial: '+1', maxDigits: 10, format: '(###) ###-####' },
  { code: 'CA', name: 'Canada', dial: '+1', maxDigits: 10, format: '(###) ###-####' },
  { code: 'CM', name: 'Cameroon', dial: '+237', maxDigits: 9, format: '# ## ## ## ##' },
  { code: 'CI', name: "Côte d'Ivoire", dial: '+225', maxDigits: 10, format: '## ## ### ###' },
  { code: 'EG', name: 'Egypt', dial: '+20', maxDigits: 10, format: '### ### ####' },
  { code: 'ET', name: 'Ethiopia', dial: '+251', maxDigits: 9, format: '## ### ####' },
  { code: 'DE', name: 'Germany', dial: '+49', maxDigits: 11, format: '### ########' },
  { code: 'IN', name: 'India', dial: '+91', maxDigits: 10, format: '##### #####' },
  { code: 'IE', name: 'Ireland', dial: '+353', maxDigits: 9, format: '## ### ####' },
  { code: 'JM', name: 'Jamaica', dial: '+1876', maxDigits: 7, format: '###-####' },
  { code: 'LR', name: 'Liberia', dial: '+231', maxDigits: 9, format: '### ### ###' },
  { code: 'MW', name: 'Malawi', dial: '+265', maxDigits: 9, format: '# #### ####' },
  { code: 'ML', name: 'Mali', dial: '+223', maxDigits: 8, format: '## ## ## ##' },
  { code: 'NL', name: 'Netherlands', dial: '+31', maxDigits: 9, format: '# ########' },
  { code: 'RW', name: 'Rwanda', dial: '+250', maxDigits: 9, format: '### ### ###' },
  { code: 'SN', name: 'Senegal', dial: '+221', maxDigits: 9, format: '## ### ## ##' },
  { code: 'SL', name: 'Sierra Leone', dial: '+232', maxDigits: 8, format: '## ######' },
  { code: 'TZ', name: 'Tanzania', dial: '+255', maxDigits: 9, format: '### ### ###' },
  { code: 'TG', name: 'Togo', dial: '+228', maxDigits: 8, format: '## ## ## ##' },
  { code: 'UG', name: 'Uganda', dial: '+256', maxDigits: 9, format: '### ### ###' },
  { code: 'ZM', name: 'Zambia', dial: '+260', maxDigits: 9, format: '## ### ####' },
  { code: 'ZW', name: 'Zimbabwe', dial: '+263', maxDigits: 9, format: '## ### ####' },
]

const PHONE_TOP_COUNT = 7

interface LocationCountry {
  code: string
  name: string
}

const LOCATION_COUNTRIES: LocationCountry[] = [
  { code: 'GH', name: 'Ghana' },
  { code: 'NG', name: 'Nigeria' },
  { code: 'KE', name: 'Kenya' },
  { code: 'ZA', name: 'South Africa' },
  { code: 'CM', name: 'Cameroon' },
  { code: 'TZ', name: 'Tanzania' },
  { code: 'UG', name: 'Uganda' },
  { code: 'GB', name: 'United Kingdom' },
  { code: 'US', name: 'United States' },
  { code: 'CA', name: 'Canada' },
  { code: 'CI', name: "Côte d'Ivoire" },
  { code: 'EG', name: 'Egypt' },
  { code: 'ET', name: 'Ethiopia' },
  { code: 'DE', name: 'Germany' },
  { code: 'IE', name: 'Ireland' },
  { code: 'JM', name: 'Jamaica' },
  { code: 'LR', name: 'Liberia' },
  { code: 'MW', name: 'Malawi' },
  { code: 'RW', name: 'Rwanda' },
  { code: 'SN', name: 'Senegal' },
  { code: 'SL', name: 'Sierra Leone' },
  { code: 'TG', name: 'Togo' },
  { code: 'ZM', name: 'Zambia' },
  { code: 'ZW', name: 'Zimbabwe' },
]

function applyFormat(digits: string, format: string): string {
  let out = ''
  let i = 0
  for (const char of format) {
    if (i >= digits.length) break
    if (char === '#') {
      out += digits[i]
      i++
    } else {
      out += char
    }
  }
  return out
}

export function OnboardingPage() {
  const { session, loading, needsOnboarding, user } = useAuth()

  const [currentStep, setCurrentStep] = useState(1)
  const [isTransitioning, setIsTransitioning] = useState(false)

  // Step 1
  const [firstName, setFirstName] = useState('')
  const [lastName, setLastName] = useState('')
  const [email, setEmail] = useState('')
  const [phoneCountry, setPhoneCountry] = useState<PhoneCountry>(PHONE_COUNTRIES[0])
  const [phoneNumber, setPhoneNumber] = useState('')
  const [phoneDropdownOpen, setPhoneDropdownOpen] = useState(false)
  const [churchRole, setChurchRole] = useState('')

  // Step 2
  const [churchName, setChurchName] = useState('')
  const [denomination, setDenomination] = useState('')
  const [churchSize, setChurchSize] = useState('')

  // Step 3
  const [locationCountry, setLocationCountry] = useState<LocationCountry>(LOCATION_COUNTRIES[0])
  const [locationDropdownOpen, setLocationDropdownOpen] = useState(false)
  const [currency, setCurrency] = useState(DEFAULT_CURRENCY)
  const [city, setCity] = useState('')
  const [address, setAddress] = useState('')
  const [postCode, setPostCode] = useState('')

  // General
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({})

  const phoneWrapperRef = useRef<HTMLDivElement>(null)
  const locationWrapperRef = useRef<HTMLDivElement>(null)

  const phoneDigits = phoneNumber.replace(/\D/g, '')
  const fullPhoneNumber = phoneDigits ? `${phoneCountry.dial}${phoneDigits}` : ''
  const displayPhoneNumber = phoneDigits
    ? `${phoneCountry.dial} ${phoneNumber}`
    : ''

  useEffect(() => {
    if (!session) return
    const loadUser = async () => {
      const { data: { user: authUser } } = await supabase.auth.getUser()
      if (!authUser) return
      const metadata = authUser.user_metadata
      const fullName = metadata?.full_name || metadata?.name || ''
      const parts = fullName.split(' ')
      setFirstName(parts[0] || '')
      setLastName(parts.slice(1).join(' ') || '')
      setEmail(authUser.email || '')
    }
    loadUser()
  }, [session])

  useEffect(() => {
    if (!phoneDropdownOpen) return
    const handler = (e: MouseEvent) => {
      if (phoneWrapperRef.current && !phoneWrapperRef.current.contains(e.target as Node)) {
        setPhoneDropdownOpen(false)
      }
    }
    document.addEventListener('mousedown', handler)
    return () => document.removeEventListener('mousedown', handler)
  }, [phoneDropdownOpen])

  useEffect(() => {
    if (!locationDropdownOpen) return
    const handler = (e: MouseEvent) => {
      if (locationWrapperRef.current && !locationWrapperRef.current.contains(e.target as Node)) {
        setLocationDropdownOpen(false)
      }
    }
    document.addEventListener('mousedown', handler)
    return () => document.removeEventListener('mousedown', handler)
  }, [locationDropdownOpen])

  if (loading) {
    return (
      <div style={{
        display: 'flex', height: '100vh', alignItems: 'center', justifyContent: 'center',
        background: '#FFFFFF',
      }}>
        <div style={{
          width: 32, height: 32, borderRadius: '50%',
          border: '3px solid #DFE2EE', borderTopColor: '#4F6BED',
          animation: 'ccms-ob-spin 0.8s linear infinite',
        }} />
        <style>{`@keyframes ccms-ob-spin { to { transform: rotate(360deg) } }`}</style>
      </div>
    )
  }

  if (!session) return <Navigate to="/login" replace />
  if (user && !needsOnboarding) return <Navigate to="/" replace />

  const goToStep = (step: number) => {
    setIsTransitioning(true)
    setTimeout(() => {
      setCurrentStep(step)
      setIsTransitioning(false)
      window.scrollTo(0, 0)
    }, 200)
  }

  const validateStep = (step: number): boolean => {
    const errors: Record<string, string> = {}
    if (step === 1) {
      if (!firstName.trim()) errors.firstName = 'First name is required'
      if (!lastName.trim()) errors.lastName = 'Last name is required'
      if (!phoneDigits) errors.phone = 'Phone number is required'
    } else if (step === 2) {
      if (!churchName.trim()) errors.churchName = 'Church name is required'
    } else if (step === 3) {
      if (!city.trim()) errors.city = 'City is required'
    }
    setFieldErrors(errors)
    return Object.keys(errors).length === 0
  }

  const handleContinue = () => {
    if (!validateStep(currentStep)) return
    goToStep(currentStep + 1)
  }

  const handleBack = () => {
    setFieldErrors({})
    goToStep(currentStep - 1)
  }

  const handlePhoneChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    let raw = e.target.value.replace(/\D/g, '')
    if (raw.startsWith('0')) raw = raw.slice(1)
    raw = raw.slice(0, phoneCountry.maxDigits)
    setPhoneNumber(applyFormat(raw, phoneCountry.format))
    setFieldErrors(p => ({ ...p, phone: '' }))
  }

  const selectPhoneCountry = (c: PhoneCountry) => {
    setPhoneCountry(c)
    setPhoneNumber('')
    setPhoneDropdownOpen(false)
  }

  const handleSubmit = async () => {
    setSaving(true)
    setError('')

    const { error: rpcError } = await supabase.rpc('setup_new_organisation', {
      p_org_name: churchName.trim(),
      p_denomination: denomination || null,
      p_church_size: churchSize || null,
      p_logo_url: null,
      p_country: locationCountry.name,
      p_city: city || null,
      p_address: address || null,
      p_post_code: postCode || null,
      p_phone: fullPhoneNumber || null,
      p_church_role: churchRole || null,
      p_first_name: firstName.trim(),
      p_last_name: lastName.trim(),
      // GHS is the database default. Leaving it out keeps signup working for
      // Ghanaian churches even if the base_currency migration isn't applied yet.
      ...(currency !== DEFAULT_CURRENCY && { p_base_currency: currency }),
    })

    if (rpcError) {
      setError(rpcError.message)
      setSaving(false)
      return
    }

    toast.success('Your organisation is ready!')
    window.location.href = '/'
  }

  return (
    <>
      <style>{`
        @import url('https://fonts.googleapis.com/css2?family=Plus+Jakarta+Sans:wght@400;500;600;700&family=IBM+Plex+Sans:wght@400;500;600&display=swap');

        @keyframes ccms-ob-spin { to { transform: rotate(360deg) } }

        .ccms-ob-page {
          min-height: 100vh;
          display: flex;
          flex-direction: column;
          align-items: center;
          background: #FFFFFF;
          padding: 48px 16px 64px;
          font-family: 'IBM Plex Sans', system-ui, sans-serif;
          color: #1B2352;
        }

        .ccms-ob-content {
          width: 100%;
          max-width: 440px;
        }

        .ccms-ob-logo {
          display: flex;
          align-items: center;
          justify-content: center;
          gap: 10px;
          margin-bottom: 32px;
        }
        .ccms-ob-logo-text {
          font-family: 'Plus Jakarta Sans', sans-serif;
          font-weight: 700;
          font-size: 18px;
          color: #1B2352;
        }

        .ccms-ob-steps {
          display: flex;
          align-items: center;
          justify-content: center;
          gap: 0;
          margin-bottom: 32px;
        }
        .ccms-ob-step-dot {
          width: 28px;
          height: 28px;
          border-radius: 50%;
          display: flex;
          align-items: center;
          justify-content: center;
          font-size: 12px;
          font-weight: 600;
          flex-shrink: 0;
          font-family: 'IBM Plex Sans', system-ui, sans-serif;
        }
        .ccms-ob-step-dot.active,
        .ccms-ob-step-dot.completed {
          background: #4F6BED;
          color: #fff;
        }
        .ccms-ob-step-dot.upcoming {
          background: transparent;
          color: #8085A0;
          border: 1.5px solid #DFE2EE;
        }
        .ccms-ob-step-line {
          width: 40px;
          height: 2px;
          flex-shrink: 0;
        }
        .ccms-ob-step-line.done { background: #4F6BED; }
        .ccms-ob-step-line.pending { background: #DFE2EE; }

        .ccms-ob-heading {
          font-family: 'Plus Jakarta Sans', sans-serif;
          font-weight: 600;
          font-size: 20px;
          color: #1B2352;
          margin: 0 0 6px 0;
          text-align: center;
        }
        .ccms-ob-subtitle {
          font-size: 14px;
          color: #4A4F6A;
          margin: 0 0 32px 0;
          text-align: center;
          line-height: 1.5;
        }

        .ccms-ob-step-content {
          transition: opacity 200ms ease-out;
          opacity: 1;
        }
        .ccms-ob-step-content.fading { opacity: 0; }

        .ccms-ob-label {
          display: block;
          font-size: 13px;
          font-weight: 500;
          color: #1B2352;
          margin-bottom: 6px;
        }
        .ccms-ob-optional {
          color: #8085A0;
          font-weight: 400;
          margin-left: 4px;
        }
        .ccms-ob-input {
          width: 100%;
          height: 42px;
          border-radius: 8px;
          border: 1px solid #DFE2EE;
          padding: 0 14px;
          font-size: 14px;
          font-family: 'IBM Plex Sans', system-ui, sans-serif;
          color: #1B2352;
          background: #fff;
          outline: none;
          transition: border-color 0.15s, box-shadow 0.15s;
          box-sizing: border-box;
        }
        .ccms-ob-input:focus {
          border-color: #4F6BED;
          box-shadow: 0 0 0 3px rgba(79, 107, 237, 0.12);
        }
        .ccms-ob-input::placeholder { color: #8085A0; }
        .ccms-ob-input.disabled {
          background: #F7F8FB;
          color: #8085A0;
          cursor: not-allowed;
        }

        .ccms-ob-select-wrap { position: relative; }
        .ccms-ob-select-wrap > svg {
          position: absolute;
          right: 12px;
          top: 50%;
          transform: translateY(-50%);
          pointer-events: none;
          color: #8085A0;
        }
        .ccms-ob-select {
          width: 100%;
          height: 42px;
          border-radius: 8px;
          border: 1px solid #DFE2EE;
          padding: 0 36px 0 14px;
          font-size: 14px;
          font-family: 'IBM Plex Sans', system-ui, sans-serif;
          color: #1B2352;
          background: #fff;
          outline: none;
          appearance: none;
          -webkit-appearance: none;
          cursor: pointer;
          transition: border-color 0.15s, box-shadow 0.15s;
        }
        .ccms-ob-select:focus {
          border-color: #4F6BED;
          box-shadow: 0 0 0 3px rgba(79, 107, 237, 0.12);
        }
        .ccms-ob-select.placeholder { color: #8085A0; }

        .ccms-ob-field-error {
          color: #EF4444;
          font-size: 12px;
          margin-top: 4px;
        }

        .ccms-ob-row { display: flex; gap: 12px; }
        .ccms-ob-row > * { flex: 1; min-width: 0; }
        .ccms-ob-field { margin-bottom: 16px; }

        .ccms-ob-btn-row {
          display: flex;
          gap: 12px;
          margin-top: 24px;
        }
        .ccms-ob-btn-primary {
          flex: 1;
          height: 42px;
          border-radius: 8px;
          border: none;
          background: #4F6BED;
          color: #fff;
          font-weight: 600;
          font-size: 14px;
          font-family: 'IBM Plex Sans', system-ui, sans-serif;
          cursor: pointer;
          transition: background 0.15s;
        }
        .ccms-ob-btn-primary:hover { background: #3D59DB; }
        .ccms-ob-btn-primary:disabled { opacity: 0.7; cursor: default; }
        .ccms-ob-btn-back {
          height: 42px;
          border-radius: 8px;
          border: 1px solid #DFE2EE;
          background: #fff;
          color: #1B2352;
          font-weight: 500;
          font-size: 14px;
          font-family: 'IBM Plex Sans', system-ui, sans-serif;
          cursor: pointer;
          padding: 0 20px;
          transition: border-color 0.15s, background 0.15s;
        }
        .ccms-ob-btn-back:hover {
          background: #F7F8FB;
          border-color: #C5CAE0;
        }

        /* Phone input group */
        .ccms-ob-phone-wrapper { position: relative; }
        .ccms-ob-phone-group {
          display: flex;
          border: 1px solid #DFE2EE;
          border-radius: 8px;
          overflow: hidden;
          height: 42px;
          transition: border-color 0.15s, box-shadow 0.15s;
          background: #fff;
        }
        .ccms-ob-phone-group:focus-within {
          border-color: #4F6BED;
          box-shadow: 0 0 0 3px rgba(79, 107, 237, 0.12);
        }
        .ccms-ob-phone-trigger {
          display: flex;
          align-items: center;
          gap: 8px;
          padding: 0 10px 0 12px;
          background: #F9FAFB;
          border: none;
          border-right: 1px solid #DFE2EE;
          cursor: pointer;
          font-size: 14px;
          font-family: 'IBM Plex Sans', system-ui, sans-serif;
          white-space: nowrap;
          color: #1B2352;
          height: 100%;
        }
        .ccms-ob-phone-trigger .fi {
          width: 20px;
          height: 15px;
          border-radius: 2px;
          box-shadow: 0 0 0 0.5px rgba(0, 0, 0, 0.05);
        }
        .ccms-ob-phone-trigger-code {
          font-weight: 500;
        }
        .ccms-ob-phone-input {
          flex: 1;
          border: none;
          padding: 0 12px;
          font-size: 14px;
          font-family: 'IBM Plex Sans', system-ui, sans-serif;
          color: #1B2352;
          background: transparent;
          outline: none;
          min-width: 0;
          letter-spacing: 0.3px;
        }
        .ccms-ob-phone-input::placeholder {
          color: #B0B4C7;
          letter-spacing: 0.3px;
        }

        /* Dropdown shared */
        .ccms-ob-dropdown {
          position: absolute;
          top: calc(100% + 4px);
          left: 0;
          right: 0;
          z-index: 50;
          background: #fff;
          border: 1px solid #DFE2EE;
          border-radius: 8px;
          box-shadow: 0 8px 24px rgba(27, 35, 82, 0.12);
          max-height: 280px;
          overflow-y: auto;
          padding: 4px 0;
        }
        .ccms-ob-dropdown-item {
          display: flex;
          align-items: center;
          gap: 10px;
          padding: 10px 14px;
          width: 100%;
          border: none;
          background: transparent;
          cursor: pointer;
          font-size: 14px;
          font-family: 'IBM Plex Sans', system-ui, sans-serif;
          color: #1B2352;
          text-align: left;
        }
        .ccms-ob-dropdown-item:hover { background: #F3F4F6; }
        .ccms-ob-dropdown-item.selected { background: #E8ECF9; }
        .ccms-ob-dropdown-item .fi {
          width: 20px;
          height: 15px;
          border-radius: 2px;
          box-shadow: 0 0 0 0.5px rgba(0, 0, 0, 0.05);
          flex-shrink: 0;
        }
        .ccms-ob-dropdown-item-name { flex: 1; }
        .ccms-ob-dropdown-item-dial {
          color: #8085A0;
          font-size: 13px;
        }
        .ccms-ob-dropdown-divider {
          height: 1px;
          background: #DFE2EE;
          margin: 4px 0;
        }

        /* Location country trigger */
        .ccms-ob-location-wrapper { position: relative; }
        .ccms-ob-country-trigger {
          display: flex;
          align-items: center;
          gap: 10px;
          width: 100%;
          height: 42px;
          border-radius: 8px;
          border: 1px solid #DFE2EE;
          padding: 0 36px 0 14px;
          font-size: 14px;
          font-family: 'IBM Plex Sans', system-ui, sans-serif;
          color: #1B2352;
          background: #fff;
          cursor: pointer;
          transition: border-color 0.15s, box-shadow 0.15s;
          text-align: left;
          position: relative;
        }
        .ccms-ob-country-trigger:focus,
        .ccms-ob-country-trigger.open {
          outline: none;
          border-color: #4F6BED;
          box-shadow: 0 0 0 3px rgba(79, 107, 237, 0.12);
        }
        .ccms-ob-country-trigger .fi {
          width: 20px;
          height: 15px;
          border-radius: 2px;
          box-shadow: 0 0 0 0.5px rgba(0, 0, 0, 0.05);
          flex-shrink: 0;
        }
        .ccms-ob-country-trigger-chevron {
          position: absolute;
          right: 12px;
          top: 50%;
          transform: translateY(-50%);
          color: #8085A0;
          pointer-events: none;
        }

        /* Summary */
        .ccms-ob-summary {
          background: #F7F8FB;
          border-radius: 10px;
          overflow: hidden;
          margin-bottom: 20px;
        }
        .ccms-ob-summary-row {
          display: flex;
          justify-content: space-between;
          align-items: center;
          padding: 12px 16px;
          border-bottom: 1px solid #E8ECF9;
        }
        .ccms-ob-summary-row:last-child { border-bottom: none; }
        .ccms-ob-summary-label { font-size: 13px; color: #8085A0; }
        .ccms-ob-summary-value {
          font-size: 13px;
          font-weight: 500;
          color: #1B2352;
          text-align: right;
        }

        .ccms-ob-invite {
          background: #1B2352;
          border-radius: 10px;
          padding: 16px 20px;
          display: flex;
          align-items: flex-start;
          gap: 12px;
          margin-bottom: 4px;
        }
        .ccms-ob-invite-icon {
          color: #7B93F5;
          flex-shrink: 0;
          margin-top: 2px;
        }
        .ccms-ob-invite-text {
          font-size: 13px;
          color: #C5CAE0;
          line-height: 1.5;
        }
        .ccms-ob-invite-text strong {
          color: #fff;
          font-weight: 600;
        }

        @media (max-width: 480px) {
          .ccms-ob-page { padding: 32px 16px 48px; }
          .ccms-ob-row { flex-direction: column; gap: 0; }
          .ccms-ob-step-line { width: 28px; }
        }
      `}</style>

      <div className="ccms-ob-page">
        <div className="ccms-ob-content">
          <div className="ccms-ob-logo">
            <svg width="32" height="32" viewBox="204 269 997 1065" fill="none">
              <g transform="translate(0.000000,1600.000000) scale(0.100000,-0.100000)"
              fill="#1B2352" stroke="none">
              <path d="M7110 12913 c-19 -2 -102 -10 -185 -19 -82 -8 -166 -17 -185 -19 -97
              -9 -443 -74 -535 -100 -64 -18 -160 -44 -205 -55 -159 -41 -280 -83 -290 -101
              -7 -12 6 -892 16 -1089 15 -320 20 -468 16 -482 -4 -17 -20 -23 -52 -18 -16 1
              -43 15 -185 90 -49 26 -160 84 -245 128 -272 140 -375 196 -378 204 -2 4 -12
              8 -21 8 -10 0 -29 8 -42 18 -13 10 -40 25 -59 32 -19 8 -55 26 -80 40 -25 15
              -70 39 -100 54 -30 15 -77 40 -105 56 -27 16 -92 50 -144 76 -106 52 -106 52
              -186 -18 -24 -21 -48 -38 -54 -38 -6 0 -11 -4 -11 -10 0 -5 -18 -27 -41 -47
              -67 -62 -279 -275 -279 -280 0 -3 -11 -14 -25 -25 -25 -19 -123 -129 -195
              -217 -19 -24 -43 -52 -52 -64 -10 -11 -18 -23 -18 -26 0 -3 -10 -17 -23 -31
              -13 -14 -38 -47 -57 -75 -18 -27 -46 -66 -60 -85 -89 -118 -108 -147 -110
              -165 -4 -36 0 -44 23 -51 12 -3 33 -15 47 -25 14 -9 59 -35 100 -57 41 -21
              118 -62 170 -90 52 -28 147 -78 210 -110 63 -33 131 -69 150 -81 19 -12 53
              -30 75 -42 96 -49 250 -130 303 -160 31 -18 75 -42 97 -54 22 -11 50 -26 63
              -33 12 -7 32 -17 45 -24 39 -21 221 -120 267 -146 212 -118 382 -201 470 -227
              47 -14 105 -32 130 -41 25 -8 64 -14 86 -14 23 0 66 -5 95 -10 129 -25 422 -6
              562 35 139 41 166 51 217 73 30 13 73 33 95 45 22 11 49 25 60 30 11 6 27 14
              35 18 8 5 31 17 50 28 19 11 44 28 55 38 11 10 36 30 55 43 81 57 280 252 280
              275 0 3 12 18 26 34 33 37 134 207 134 226 0 8 5 17 10 20 6 3 10 15 10 26 0
              10 3 19 8 19 18 0 92 214 92 266 0 17 9 57 21 90 20 57 21 70 15 479 -3 231
              -10 465 -16 520 -6 55 -14 334 -19 619 -7 489 -9 520 -26 532 -18 14 -32 15
              -105 7z M7592 12895 c-10 -21 -10 -133 -2 -524 6 -273 15 -599 21 -726 5 -126
              14 -375 19 -553 7 -254 13 -333 26 -375 9 -28 20 -77 25 -107 12 -88 24 -131
              51 -190 15 -30 36 -77 47 -105 24 -55 27 -61 85 -155 57 -94 203 -266 276
              -325 82 -67 169 -134 195 -150 79 -51 286 -155 308 -155 7 0 21 -6 32 -14 11
              -7 38 -16 61 -19 22 -4 63 -13 90 -21 139 -40 416 -59 524 -35 25 5 77 13 115
              18 39 5 86 15 105 24 19 8 58 20 85 26 28 7 77 25 109 42 33 16 65 29 72 29 6
              0 42 18 78 40 36 22 70 40 76 40 5 0 10 5 10 10 0 6 5 10 10 10 6 0 37 18 69
              40 32 22 63 40 68 40 6 0 17 7 24 16 7 9 33 26 59 39 74 37 114 60 146 81 16
              11 46 29 67 39 20 11 37 23 37 27 0 5 5 8 11 8 6 0 80 43 164 95 84 52 156 95
              159 95 4 0 37 20 74 44 37 24 123 77 192 119 69 41 155 93 192 116 37 22 72
              41 78 41 5 0 10 5 10 10 0 6 6 10 13 11 23 1 200 115 221 142 l20 27 -20 27
              c-52 71 -94 133 -94 140 0 5 -10 20 -23 35 -49 59 -56 68 -74 95 -9 15 -34 45
              -55 67 -21 21 -38 42 -38 47 0 5 -17 26 -37 47 -21 21 -48 51 -60 66 -21 28
              -276 299 -301 320 -7 6 -54 51 -105 99 -50 49 -108 101 -127 115 -19 15 -42
              35 -52 45 -27 25 -46 22 -132 -28 -44 -25 -83 -45 -87 -45 -4 0 -9 -4 -11 -8
              -2 -4 -34 -26 -72 -48 -110 -62 -163 -94 -254 -155 -24 -16 -47 -29 -53 -29
              -5 0 -20 -9 -32 -21 -12 -11 -43 -30 -69 -42 -27 -12 -48 -25 -48 -29 0 -5 -5
              -8 -10 -8 -6 0 -29 -13 -52 -30 -22 -16 -45 -30 -50 -30 -5 0 -24 -10 -41 -23
              -18 -13 -77 -49 -132 -81 -112 -63 -127 -72 -170 -101 -16 -11 -47 -28 -67
              -39 -20 -10 -45 -26 -55 -35 -26 -24 -120 -53 -124 -38 -2 7 -30 835 -39 1152
              -10 372 -16 472 -28 492 -10 16 -199 81 -282 98 -19 4 -46 12 -60 18 -14 6
              -32 11 -40 12 -13 2 -131 30 -292 71 -32 8 -72 14 -90 14 -18 0 -65 7 -103 16
              -39 9 -119 20 -178 24 -59 5 -131 13 -160 19 -29 5 -106 13 -172 16 l-121 7
              -12 -27z M5380 12543 c-8 -3 -19 -10 -25 -15 -5 -4 -44 -30 -86 -56 -41 -26
              -84 -52 -95 -59 -31 -20 -124 -77 -143 -88 -9 -5 -42 -27 -73 -47 -31 -21 -59
              -38 -62 -38 -3 0 -15 -8 -26 -17 -22 -19 -70 -49 -135 -84 -22 -12 -52 -31
              -66 -43 -25 -20 -40 -29 -138 -86 -25 -14 -46 -31 -48 -36 -2 -6 36 -30 84
              -53 48 -24 95 -46 103 -51 8 -4 78 -39 155 -77 614 -308 626 -313 631 -298 5
              12 -12 392 -41 955 -3 47 -5 88 -5 93 0 8 -8 8 -30 0z M9415 12378 c2 -79 7
              -294 10 -478 6 -380 12 -460 31 -460 7 0 48 22 91 48 43 27 89 55 103 63 14 8
              27 16 30 19 3 3 16 11 29 18 63 36 92 53 166 96 90 52 81 46 195 118 47 29
              103 61 125 72 22 11 42 23 45 27 3 3 29 19 58 35 28 15 52 34 52 40 0 12 -65
              55 -175 114 -72 39 -128 72 -145 85 -8 7 -42 27 -75 45 -60 32 -113 63 -377
              219 -76 44 -145 81 -153 81 -12 0 -14 -21 -10 -142z M3015 10313 c-14 -15 -25
              -32 -25 -38 -1 -5 -12 -23 -25 -40 -14 -16 -39 -66 -56 -110 -18 -44 -38 -87
              -45 -95 -7 -8 -26 -51 -42 -95 -17 -44 -41 -102 -55 -130 -13 -27 -30 -68 -37
              -90 -7 -22 -16 -48 -21 -57 -5 -10 -9 -24 -9 -32 0 -7 -10 -35 -22 -62 -25
              -56 -55 -157 -67 -224 -4 -25 -17 -67 -29 -94 -12 -27 -22 -65 -22 -85 0 -20
              -4 -41 -10 -47 -10 -10 -29 -127 -30 -181 0 -27 7 -37 48 -65 52 -37 72 -49
              120 -73 17 -10 32 -21 32 -26 0 -5 5 -9 11 -9 5 0 37 -18 69 -40 32 -22 63
              -40 68 -40 5 0 27 -12 48 -28 21 -15 51 -33 66 -41 15 -8 36 -21 46 -30 10 -9
              33 -25 52 -35 19 -11 79 -48 132 -83 54 -34 100 -63 103 -63 4 0 33 -18 65
              -40 32 -22 61 -40 65 -40 7 0 146 -91 163 -107 7 -7 19 -13 26 -13 7 0 30 -13
              52 -30 21 -16 47 -30 57 -30 9 0 17 -4 17 -9 0 -5 12 -15 28 -22 64 -32 151
              -95 151 -111 1 -17 -71 -62 -264 -163 -135 -71 -149 -79 -155 -85 -7 -7 -37
              -24 -163 -89 -61 -32 -136 -72 -165 -89 -29 -18 -59 -32 -65 -32 -7 0 -17 -4
              -22 -9 -12 -11 -58 -37 -185 -104 -52 -27 -101 -54 -107 -59 -7 -6 -45 -27
              -85 -48 -129 -66 -163 -85 -166 -92 -2 -5 -10 -8 -18 -8 -7 0 -21 -11 -29 -24
              -15 -23 -15 -35 5 -163 11 -76 25 -146 30 -155 6 -10 10 -34 10 -53 0 -20 10
              -55 22 -78 12 -23 25 -62 29 -87 10 -57 42 -169 55 -195 6 -11 21 -51 34 -90
              35 -108 73 -208 86 -230 7 -11 24 -55 39 -98 15 -44 37 -94 49 -112 13 -18 28
              -48 35 -66 7 -19 18 -43 24 -54 6 -11 17 -32 24 -47 7 -14 20 -28 27 -31 18
              -7 56 3 56 14 0 5 8 9 18 9 10 0 22 4 28 10 5 5 36 24 69 41 190 100 244 129
              285 153 25 14 56 30 69 36 13 6 50 26 83 45 32 19 64 35 69 35 6 0 23 8 37 19
              15 10 61 36 102 58 41 22 104 56 140 75 115 63 202 109 330 176 69 35 145 77
              170 92 25 15 55 31 68 35 12 3 22 11 22 16 0 5 6 9 14 9 16 0 103 48 111 61 4
              5 13 9 22 9 9 0 24 6 32 14 9 7 42 27 74 44 67 37 108 64 167 112 70 58 196
              186 247 253 26 34 50 64 55 67 4 3 22 35 40 70 18 36 45 83 60 106 14 22 34
              63 43 90 9 27 23 63 30 79 59 131 87 303 89 534 2 266 -27 402 -133 633 -11
              26 -21 49 -21 52 0 3 -13 25 -30 49 -16 25 -30 50 -30 56 0 6 -4 11 -10 11 -5
              0 -10 8 -10 18 0 9 -13 32 -28 49 -15 18 -38 47 -52 64 -79 100 -118 141 -222
              231 -66 57 -205 153 -239 163 -10 4 -19 11 -19 16 0 5 -6 9 -13 9 -7 0 -36 16
              -66 35 -29 19 -57 35 -62 35 -6 0 -19 8 -30 19 -11 10 -49 33 -84 52 -36 19
              -65 37 -65 41 0 5 -5 8 -10 8 -6 0 -29 12 -53 28 -23 15 -47 29 -52 32 -13 6
              -230 140 -302 186 -29 19 -58 34 -65 34 -7 0 -29 14 -48 30 -19 16 -39 30 -44
              30 -5 0 -24 11 -42 25 -18 14 -36 25 -41 25 -5 0 -31 15 -58 33 -28 19 -81 51
              -120 72 -38 20 -77 43 -85 50 -8 7 -32 22 -52 34 -95 53 -116 65 -155 92 -23
              16 -49 29 -57 29 -9 0 -16 4 -16 8 0 5 -12 15 -27 23 -16 8 -48 26 -72 41 -25
              16 -48 28 -53 28 -4 0 -19 -12 -33 -27z M2416 8533 c-9 -9 -7 -1066 2 -1080 6
              -10 12 -8 24 5 24 25 39 36 78 55 19 10 67 37 105 62 39 24 75 44 81 45 6 0
              19 9 28 19 10 11 32 25 49 32 18 7 48 25 68 41 20 15 39 28 42 28 3 0 43 23
              89 51 90 56 124 76 177 105 19 11 44 27 55 36 11 10 29 21 40 24 11 4 26 13
              34 20 7 8 20 18 29 23 24 13 9 37 -39 61 -24 11 -63 32 -88 46 -25 14 -72 40
              -105 58 -33 18 -78 43 -100 56 -22 13 -62 36 -90 50 -27 15 -76 43 -108 61
              -84 49 -152 86 -233 129 -40 20 -85 47 -101 58 -17 12 -33 19 -37 15z M8960
              6630 c-47 -5 -108 -15 -135 -23 -28 -9 -77 -23 -110 -32 -66 -19 -72 -21 -165
              -62 -106 -47 -273 -143 -301 -175 -9 -10 -21 -18 -27 -18 -12 0 -216 -202
              -252 -250 -14 -18 -37 -47 -51 -64 -43 -52 -124 -197 -153 -271 -15 -38 -33
              -81 -40 -95 -15 -28 -37 -106 -56 -195 -6 -33 -17 -71 -22 -85 -6 -14 -14
              -183 -19 -400 -4 -206 -12 -485 -18 -620 -6 -135 -15 -423 -21 -640 -6 -217
              -13 -442 -17 -500 -8 -141 -5 -144 121 -135 50 4 138 13 195 21 58 8 129 14
              159 14 30 0 80 7 111 15 31 8 94 19 141 24 47 6 108 17 135 25 28 9 63 16 80
              16 16 0 47 6 70 14 22 8 65 19 95 26 30 7 87 22 125 35 39 12 90 28 115 35 25
              6 64 20 88 31 23 10 49 19 57 19 44 0 47 32 65 700 15 543 39 1032 52 1047 16
              20 36 16 92 -19 28 -17 69 -41 91 -53 22 -12 63 -35 90 -50 28 -15 75 -43 105
              -63 116 -74 156 -98 184 -110 16 -7 61 -34 100 -61 40 -26 76 -50 82 -52 13
              -5 202 -117 234 -138 14 -9 84 -52 155 -95 72 -43 175 -106 230 -141 l100 -64
              33 19 c18 11 55 41 83 67 110 105 366 362 396 399 18 21 46 55 63 74 17 19 45
              53 63 74 18 22 46 55 63 75 17 20 46 59 64 86 18 28 39 57 47 65 22 25 143
              198 143 205 0 4 9 20 21 36 37 52 25 77 -71 136 -47 30 -92 57 -100 60 -8 4
              -44 26 -80 48 -36 23 -89 55 -117 70 -29 16 -53 32 -53 37 0 4 -5 8 -11 8 -6
              0 -31 14 -56 30 -24 17 -46 30 -49 30 -3 0 -25 14 -49 30 -24 17 -50 30 -58
              30 -9 0 -17 3 -19 8 -2 4 -23 18 -48 31 -25 14 -94 56 -155 94 -128 81 -227
              142 -271 167 -17 10 -42 24 -55 32 -12 7 -32 21 -43 31 -11 9 -25 17 -31 17
              -6 0 -62 32 -125 72 -156 97 -192 118 -212 125 -10 3 -18 9 -18 14 0 5 -5 9
              -10 9 -6 0 -29 12 -53 27 -69 45 -97 58 -212 101 -128 47 -222 71 -320 83 -85
              10 -329 9 -445 -1z M5560 6589 c-52 -4 -108 -12 -123 -18 -16 -6 -42 -11 -58
              -11 -16 0 -47 -9 -69 -20 -22 -11 -55 -20 -75 -20 -19 0 -35 -4 -35 -8 0 -4
              -21 -14 -47 -21 -27 -8 -50 -17 -53 -21 -6 -8 -135 -70 -146 -70 -4 0 -15 -6
              -23 -14 -9 -7 -41 -26 -71 -42 -30 -16 -57 -31 -60 -34 -3 -4 -21 -12 -40 -20
              -19 -8 -37 -16 -40 -19 -11 -12 -50 -31 -65 -31 -8 0 -15 -4 -15 -8 0 -5 -26
              -21 -57 -35 -32 -15 -78 -39 -103 -54 -25 -14 -72 -41 -105 -58 -121 -65 -130
              -70 -133 -77 -2 -5 -11 -8 -20 -8 -8 0 -23 -6 -31 -14 -9 -8 -74 -44 -146 -81
              -149 -77 -199 -106 -203 -117 -2 -4 -9 -8 -16 -8 -14 0 -218 -100 -226 -111
              -3 -3 -52 -31 -110 -61 -58 -30 -127 -68 -155 -83 -27 -15 -68 -37 -90 -48
              -51 -28 -75 -48 -75 -63 0 -12 166 -263 180 -274 4 -3 19 -23 33 -45 14 -22
              36 -51 49 -65 12 -14 35 -41 49 -60 15 -19 37 -47 50 -61 13 -15 51 -59 84
              -99 162 -197 494 -524 544 -537 24 -6 177 65 316 148 33 19 76 42 95 49 19 8
              55 27 79 42 25 15 51 28 58 28 7 0 13 5 13 10 0 6 9 10 19 10 11 0 23 5 26 10
              3 6 23 18 43 29 68 34 356 183 432 224 41 22 134 70 205 107 72 36 156 81 188
              99 35 20 68 31 85 29 l27 -3 -3 -180 c-2 -99 -8 -241 -13 -315 -5 -74 -12
              -374 -16 -666 l-6 -530 29 -11 c50 -19 146 -50 239 -78 50 -15 114 -36 143
              -46 29 -10 68 -19 87 -19 19 0 35 -4 35 -10 0 -5 15 -10 33 -11 17 0 70 -9
              117 -20 47 -11 117 -24 155 -29 39 -4 98 -15 131 -24 34 -9 88 -16 120 -16 33
              0 106 -7 164 -15 58 -8 137 -15 177 -15 60 0 74 3 82 18 6 11 10 143 10 318 1
              164 6 394 11 509 6 116 17 345 25 510 8 165 15 415 15 555 0 237 -2 262 -25
              355 -13 55 -25 108 -25 117 0 10 -6 32 -14 50 -8 18 -24 66 -37 106 -12 39
              -25 72 -29 72 -3 0 -12 17 -19 38 -8 20 -32 66 -54 102 -22 36 -49 81 -60 100
              -39 66 -160 206 -236 274 -13 11 -29 26 -35 31 -92 83 -193 149 -316 207 -172
              81 -233 103 -355 130 -165 36 -315 44 -515 27z M9452 4548 c-7 -7 -12 -45 -12
              -97 0 -48 -4 -135 -9 -196 -6 -60 -15 -240 -21 -400 -6 -159 -13 -305 -15
              -322 -3 -26 0 -33 13 -33 13 0 478 223 567 272 11 6 47 25 80 41 33 16 68 33
              78 38 10 6 60 30 110 55 51 25 99 49 107 53 27 15 21 36 -17 56 -20 11 -69 41
              -108 66 -38 25 -86 54 -105 65 -19 10 -37 22 -40 25 -3 4 -34 24 -70 45 -36
              21 -72 43 -81 49 -16 10 -28 18 -169 109 -47 30 -90 59 -97 65 -7 6 -17 11
              -22 11 -5 0 -16 7 -24 14 -8 8 -32 25 -53 36 -22 12 -53 30 -70 41 -23 14 -33
              16 -42 7z M5400 4531 c-19 -9 -37 -18 -40 -21 -5 -5 -35 -22 -72 -42 -13 -6
              -30 -15 -38 -19 -8 -5 -37 -20 -65 -34 -164 -84 -325 -170 -357 -191 -21 -13
              -42 -24 -48 -24 -10 0 -51 -21 -60 -31 -3 -3 -23 -13 -45 -24 -22 -10 -57 -29
              -77 -42 -21 -12 -44 -23 -52 -23 -24 0 -37 -24 -23 -42 6 -8 75 -55 152 -104
              190 -120 238 -151 252 -164 7 -5 17 -10 23 -10 5 0 10 -4 10 -10 0 -5 5 -10
              11 -10 6 0 38 -18 70 -40 32 -22 61 -40 64 -40 3 0 11 -5 18 -11 7 -5 71 -48
              142 -94 124 -81 185 -106 171 -69 -5 13 -1 286 16 957 1 48 -2 91 -8 96 -5 5
              -23 2 -44 -8z"/>
              </g>
            </svg>
            <span className="ccms-ob-logo-text">Centry</span>
          </div>

          <div className="ccms-ob-steps">
            {[1, 2, 3, 4].map((step, i) => (
              <div key={step} style={{ display: 'flex', alignItems: 'center' }}>
                <div className={`ccms-ob-step-dot ${
                  step < currentStep ? 'completed' :
                  step === currentStep ? 'active' : 'upcoming'
                }`}>
                  {step}
                </div>
                {i < 3 && (
                  <div className={`ccms-ob-step-line ${
                    step < currentStep ? 'done' : 'pending'
                  }`} />
                )}
              </div>
            ))}
          </div>

          <div className={`ccms-ob-step-content ${isTransitioning ? 'fading' : ''}`}>

            {/* Step 1: Profile */}
            {currentStep === 1 && (
              <div>
                <h1 className="ccms-ob-heading">Set up your profile</h1>
                <p className="ccms-ob-subtitle">
                  We pulled some details from your Google account. Fill in the rest so your team recognizes you.
                </p>

                <div className="ccms-ob-row">
                  <div className="ccms-ob-field">
                    <label className="ccms-ob-label">First name</label>
                    <input
                      className="ccms-ob-input"
                      value={firstName}
                      onChange={e => { setFirstName(e.target.value); setFieldErrors(p => ({ ...p, firstName: '' })) }}
                      placeholder="John"
                    />
                    {fieldErrors.firstName && <div className="ccms-ob-field-error">{fieldErrors.firstName}</div>}
                  </div>
                  <div className="ccms-ob-field">
                    <label className="ccms-ob-label">Last name</label>
                    <input
                      className="ccms-ob-input"
                      value={lastName}
                      onChange={e => { setLastName(e.target.value); setFieldErrors(p => ({ ...p, lastName: '' })) }}
                      placeholder="Doe"
                    />
                    {fieldErrors.lastName && <div className="ccms-ob-field-error">{fieldErrors.lastName}</div>}
                  </div>
                </div>

                <div className="ccms-ob-field">
                  <label className="ccms-ob-label">Email</label>
                  <input className="ccms-ob-input disabled" value={email} readOnly tabIndex={-1} />
                </div>

                <div className="ccms-ob-field">
                  <label className="ccms-ob-label">Phone number</label>
                  <div className="ccms-ob-phone-wrapper" ref={phoneWrapperRef}>
                    <div className="ccms-ob-phone-group">
                      <button
                        type="button"
                        className="ccms-ob-phone-trigger"
                        onClick={() => setPhoneDropdownOpen(o => !o)}
                      >
                        <span className={`fi fi-${phoneCountry.code.toLowerCase()}`} />
                        <span className="ccms-ob-phone-trigger-code">{phoneCountry.dial}</span>
                        <ChevronDown size={14} color="#8085A0" />
                      </button>
                      <input
                        className="ccms-ob-phone-input"
                        type="tel"
                        value={phoneNumber}
                        onChange={handlePhoneChange}
                        placeholder={phoneCountry.format.replace(/#/g, '-')}
                        inputMode="tel"
                      />
                    </div>
                    {phoneDropdownOpen && (
                      <div className="ccms-ob-dropdown">
                        {PHONE_COUNTRIES.map((c, i) => (
                          <div key={c.code}>
                            {i === PHONE_TOP_COUNT && <div className="ccms-ob-dropdown-divider" />}
                            <button
                              type="button"
                              className={`ccms-ob-dropdown-item ${c.code === phoneCountry.code ? 'selected' : ''}`}
                              onClick={() => selectPhoneCountry(c)}
                            >
                              <span className={`fi fi-${c.code.toLowerCase()}`} />
                              <span className="ccms-ob-dropdown-item-name">{c.name}</span>
                              <span className="ccms-ob-dropdown-item-dial">{c.dial}</span>
                            </button>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                  {fieldErrors.phone && <div className="ccms-ob-field-error">{fieldErrors.phone}</div>}
                </div>

                <div className="ccms-ob-field">
                  <label className="ccms-ob-label">Role in church</label>
                  <div className="ccms-ob-select-wrap">
                    <select
                      className={`ccms-ob-select ${!churchRole ? 'placeholder' : ''}`}
                      value={churchRole}
                      onChange={e => setChurchRole(e.target.value)}
                    >
                      <option value="" disabled>Select your role</option>
                      {CHURCH_ROLES.map(r => <option key={r} value={r}>{r}</option>)}
                    </select>
                    <ChevronDown size={16} />
                  </div>
                </div>

                <div className="ccms-ob-btn-row">
                  <button className="ccms-ob-btn-primary" type="button" onClick={handleContinue}>
                    Continue
                  </button>
                </div>
              </div>
            )}

            {/* Step 2: Church */}
            {currentStep === 2 && (
              <div>
                <h1 className="ccms-ob-heading">Tell us about your church</h1>
                <p className="ccms-ob-subtitle">
                  This creates your organization in Centry. You can update everything later.
                </p>

                <div className="ccms-ob-field">
                  <label className="ccms-ob-label">Church name</label>
                  <input
                    className="ccms-ob-input"
                    value={churchName}
                    onChange={e => { setChurchName(e.target.value); setFieldErrors(p => ({ ...p, churchName: '' })) }}
                    placeholder="Your religious organisation"
                  />
                  {fieldErrors.churchName && <div className="ccms-ob-field-error">{fieldErrors.churchName}</div>}
                </div>

                <div className="ccms-ob-field">
                  <label className="ccms-ob-label">Denomination</label>
                  <div className="ccms-ob-select-wrap">
                    <select
                      className={`ccms-ob-select ${!denomination ? 'placeholder' : ''}`}
                      value={denomination}
                      onChange={e => setDenomination(e.target.value)}
                    >
                      <option value="" disabled>Select denomination</option>
                      {DENOMINATIONS.map(d => <option key={d} value={d}>{d}</option>)}
                    </select>
                    <ChevronDown size={16} />
                  </div>
                </div>

                <div className="ccms-ob-field">
                  <label className="ccms-ob-label">Church size</label>
                  <div className="ccms-ob-select-wrap">
                    <select
                      className={`ccms-ob-select ${!churchSize ? 'placeholder' : ''}`}
                      value={churchSize}
                      onChange={e => setChurchSize(e.target.value)}
                    >
                      <option value="" disabled>Select size</option>
                      {CHURCH_SIZES.map(s => <option key={s} value={s}>{s}</option>)}
                    </select>
                    <ChevronDown size={16} />
                  </div>
                </div>

                <div className="ccms-ob-btn-row">
                  <button className="ccms-ob-btn-back" type="button" onClick={handleBack}>
                    Back
                  </button>
                  <button className="ccms-ob-btn-primary" type="button" onClick={handleContinue}>
                    Continue
                  </button>
                </div>
              </div>
            )}

            {/* Step 3: Location */}
            {currentStep === 3 && (
              <div>
                <h1 className="ccms-ob-heading">Where are you located?</h1>
                <p className="ccms-ob-subtitle">
                  Helps us tailor currency, payments, and regional features for your church.
                </p>

                <div className="ccms-ob-field">
                  <label className="ccms-ob-label">Country</label>
                  <div className="ccms-ob-location-wrapper" ref={locationWrapperRef}>
                    <button
                      type="button"
                      className={`ccms-ob-country-trigger ${locationDropdownOpen ? 'open' : ''}`}
                      onClick={() => setLocationDropdownOpen(o => !o)}
                    >
                      <span className={`fi fi-${locationCountry.code.toLowerCase()}`} />
                      <span>{locationCountry.name}</span>
                      <ChevronDown size={16} className="ccms-ob-country-trigger-chevron" />
                    </button>
                    {locationDropdownOpen && (
                      <div className="ccms-ob-dropdown">
                        {LOCATION_COUNTRIES.map(c => (
                          <button
                            type="button"
                            key={c.code}
                            className={`ccms-ob-dropdown-item ${c.code === locationCountry.code ? 'selected' : ''}`}
                            onClick={() => {
                              setLocationCountry(c)
                              setCurrency(currencyForCountry(c.name))
                              setLocationDropdownOpen(false)
                            }}
                          >
                            <span className={`fi fi-${c.code.toLowerCase()}`} />
                            <span className="ccms-ob-dropdown-item-name">{c.name}</span>
                          </button>
                        ))}
                      </div>
                    )}
                  </div>
                </div>

                <div className="ccms-ob-field">
                  <label className="ccms-ob-label" htmlFor="ob-currency">Currency</label>
                  <div className="ccms-ob-select-wrap">
                    <select
                      id="ob-currency"
                      className="ccms-ob-select"
                      value={currency}
                      onChange={e => setCurrency(e.target.value)}
                    >
                      {CURRENCIES.map(c => <option key={c.code} value={c.code}>{c.code} — {c.name}</option>)}
                    </select>
                    <ChevronDown size={16} />
                  </div>
                </div>

                <div className="ccms-ob-field">
                  <label className="ccms-ob-label">City / Town</label>
                  <input
                    className="ccms-ob-input"
                    value={city}
                    onChange={e => { setCity(e.target.value); setFieldErrors(p => ({ ...p, city: '' })) }}
                    placeholder="Accra"
                  />
                  {fieldErrors.city && <div className="ccms-ob-field-error">{fieldErrors.city}</div>}
                </div>

                <div className="ccms-ob-field">
                  <label className="ccms-ob-label">
                    Street address <span className="ccms-ob-optional">optional</span>
                  </label>
                  <input
                    className="ccms-ob-input"
                    value={address}
                    onChange={e => setAddress(e.target.value)}
                    placeholder="123 Main Street"
                  />
                </div>

                <div className="ccms-ob-field">
                  <label className="ccms-ob-label">
                    Post code <span className="ccms-ob-optional">optional</span>
                  </label>
                  <input
                    className="ccms-ob-input"
                    value={postCode}
                    onChange={e => setPostCode(e.target.value)}
                    placeholder="GA-XXX-XXXX"
                  />
                </div>

                <div className="ccms-ob-btn-row">
                  <button className="ccms-ob-btn-back" type="button" onClick={handleBack}>
                    Back
                  </button>
                  <button className="ccms-ob-btn-primary" type="button" onClick={handleContinue}>
                    Continue
                  </button>
                </div>
              </div>
            )}

            {/* Step 4: Summary */}
            {currentStep === 4 && (
              <div>
                <h1 className="ccms-ob-heading">You're ready to go</h1>
                <p className="ccms-ob-subtitle">
                  Here's what we set up. Change anything from Settings once you're inside.
                </p>

                <div className="ccms-ob-summary">
                  <SummaryRow label="Name" value={`${firstName} ${lastName}`} />
                  <SummaryRow label="Email" value={email} />
                  {displayPhoneNumber && <SummaryRow label="Phone" value={displayPhoneNumber} />}
                  {churchRole && <SummaryRow label="Role" value={churchRole} />}
                  <SummaryRow label="Church" value={churchName} />
                  {denomination && <SummaryRow label="Denomination" value={denomination} />}
                  {churchSize && <SummaryRow label="Size" value={churchSize} />}
                  <SummaryRow label="Location" value={[city, locationCountry.name].filter(Boolean).join(', ')} />
                  <SummaryRow label="Currency" value={currency} />
                </div>

                <div className="ccms-ob-invite">
                  <Users size={20} className="ccms-ob-invite-icon" />
                  <div className="ccms-ob-invite-text">
                    <strong>Bring your team on board.</strong> Head to Settings, then Invite Members to add your leadership, volunteers, and staff.
                  </div>
                </div>

                {error && (
                  <div style={{ color: '#EF4444', fontSize: 13, marginTop: 12, textAlign: 'center' }}>
                    {error}
                  </div>
                )}

                <div className="ccms-ob-btn-row">
                  <button className="ccms-ob-btn-back" type="button" onClick={handleBack} disabled={saving}>
                    Back
                  </button>
                  <button
                    className="ccms-ob-btn-primary"
                    type="button"
                    onClick={handleSubmit}
                    disabled={saving}
                  >
                    {saving ? 'Setting up...' : 'Get started'}
                  </button>
                </div>
              </div>
            )}

          </div>
        </div>
      </div>
    </>
  )
}

function SummaryRow({ label, value }: { label: string; value: string }) {
  return (
    <div className="ccms-ob-summary-row">
      <span className="ccms-ob-summary-label">{label}</span>
      <span className="ccms-ob-summary-value">{value}</span>
    </div>
  )
}
