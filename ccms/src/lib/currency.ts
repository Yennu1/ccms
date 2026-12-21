// Currencies a church can choose, and how money is written in each of them.
// UI code should format through useMoney() (contexts/CurrencyContext) rather
// than calling these directly, so that it always uses the church's currency.

export const DEFAULT_CURRENCY = 'GHS'

export interface Currency {
  code: string
  name: string
  symbol: string
  /** Digits after the decimal point in normal use. */
  decimals: number
  /** Locale that decides separators and symbol position. */
  locale: string
  /** flag-icons code. For shared currencies see currencyFlag(). */
  flag: string
}

export const CURRENCIES: Currency[] = [
  { code: 'GHS', name: 'Ghanaian Cedi', symbol: '₵', decimals: 2, locale: 'en-GH', flag: 'gh' },
  { code: 'NGN', name: 'Nigerian Naira', symbol: '₦', decimals: 2, locale: 'en-NG', flag: 'ng' },
  { code: 'KES', name: 'Kenyan Shilling', symbol: 'KSh', decimals: 2, locale: 'en-KE', flag: 'ke' },
  { code: 'ZAR', name: 'South African Rand', symbol: 'R', decimals: 2, locale: 'en-ZA', flag: 'za' },
  { code: 'USD', name: 'US Dollar', symbol: '$', decimals: 2, locale: 'en-US', flag: 'us' },
  { code: 'GBP', name: 'British Pound', symbol: '£', decimals: 2, locale: 'en-GB', flag: 'gb' },
  { code: 'EUR', name: 'Euro', symbol: '€', decimals: 2, locale: 'en-IE', flag: 'eu' },
  { code: 'CAD', name: 'Canadian Dollar', symbol: 'CA$', decimals: 2, locale: 'en-CA', flag: 'ca' },
  { code: 'XOF', name: 'West African CFA Franc', symbol: 'F CFA', decimals: 0, locale: 'fr-SN', flag: 'sn' },
  { code: 'XAF', name: 'Central African CFA Franc', symbol: 'FCFA', decimals: 0, locale: 'fr-CM', flag: 'cm' },
  { code: 'EGP', name: 'Egyptian Pound', symbol: 'E£', decimals: 2, locale: 'en-EG', flag: 'eg' },
  { code: 'ETB', name: 'Ethiopian Birr', symbol: 'Br', decimals: 2, locale: 'en-ET', flag: 'et' },
  { code: 'JMD', name: 'Jamaican Dollar', symbol: 'J$', decimals: 2, locale: 'en-JM', flag: 'jm' },
  { code: 'LRD', name: 'Liberian Dollar', symbol: 'L$', decimals: 2, locale: 'en-LR', flag: 'lr' },
  { code: 'MWK', name: 'Malawian Kwacha', symbol: 'MK', decimals: 2, locale: 'en-MW', flag: 'mw' },
  { code: 'RWF', name: 'Rwandan Franc', symbol: 'FRw', decimals: 0, locale: 'en-RW', flag: 'rw' },
  { code: 'SLE', name: 'Sierra Leonean Leone', symbol: 'Le', decimals: 2, locale: 'en-SL', flag: 'sl' },
  { code: 'TZS', name: 'Tanzanian Shilling', symbol: 'TSh', decimals: 0, locale: 'en-TZ', flag: 'tz' },
  { code: 'UGX', name: 'Ugandan Shilling', symbol: 'USh', decimals: 0, locale: 'en-UG', flag: 'ug' },
  { code: 'ZMW', name: 'Zambian Kwacha', symbol: 'K', decimals: 2, locale: 'en-ZM', flag: 'zm' },
  { code: 'ZWG', name: 'Zimbabwe Gold', symbol: 'ZiG', decimals: 2, locale: 'en-ZW', flag: 'zw' },
]

// Keyed by the country names stored in organisations.country (OnboardingPage).
const COUNTRY_DEFAULTS: Record<string, { currency: string; locale?: string; flag?: string }> = {
  'Ghana': { currency: 'GHS' },
  'Nigeria': { currency: 'NGN' },
  'Kenya': { currency: 'KES' },
  'South Africa': { currency: 'ZAR' },
  'Cameroon': { currency: 'XAF' },
  'Tanzania': { currency: 'TZS' },
  'Uganda': { currency: 'UGX' },
  'United Kingdom': { currency: 'GBP' },
  'United States': { currency: 'USD' },
  'Canada': { currency: 'CAD' },
  "Côte d'Ivoire": { currency: 'XOF', locale: 'fr-CI', flag: 'ci' },
  'Egypt': { currency: 'EGP' },
  'Ethiopia': { currency: 'ETB' },
  'Germany': { currency: 'EUR', locale: 'de-DE' },
  'Ireland': { currency: 'EUR', locale: 'en-IE' },
  'Jamaica': { currency: 'JMD' },
  'Liberia': { currency: 'LRD' },
  'Malawi': { currency: 'MWK' },
  'Rwanda': { currency: 'RWF' },
  'Senegal': { currency: 'XOF', locale: 'fr-SN', flag: 'sn' },
  'Sierra Leone': { currency: 'SLE' },
  'Togo': { currency: 'XOF', locale: 'fr-TG', flag: 'tg' },
  'Zambia': { currency: 'ZMW' },
  'Zimbabwe': { currency: 'ZWG' },
}

export function getCurrency(code: string | null | undefined): Currency {
  return CURRENCIES.find(c => c.code === code) ?? CURRENCIES[0]
}

/**
 * The flag to show for a currency. The CFA franc has no flag of its own, so a
 * church in a country that uses it sees that country's flag. Otherwise it falls
 * back to the country that hosts the central bank (Senegal, Cameroon).
 */
export function currencyFlag(code: string, country?: string | null): string {
  const local = COUNTRY_DEFAULTS[country ?? '']
  return (local?.currency === code && local.flag) || getCurrency(code).flag
}

/** The currency to suggest for a church in this country. */
export function currencyForCountry(country: string | null | undefined): string {
  return COUNTRY_DEFAULTS[country ?? '']?.currency ?? DEFAULT_CURRENCY
}

export interface MoneyFormatOptions {
  /** Minimum digits after the decimal point. Defaults to the currency's own. */
  minDecimals?: number
  /** Maximum digits after the decimal point. Defaults to the currency's own. */
  maxDecimals?: number
  /** Shorten thousands and above: ₵5K, ₵1.2M. For chart axes. */
  compact?: boolean
}

export interface MoneyFormatter {
  currency: Currency
  format: (amount: number, options?: MoneyFormatOptions) => string
}

export function createMoneyFormatter(code: string, country?: string | null): MoneyFormatter {
  const currency = getCurrency(code)
  // The country only decides the layout when it uses this currency itself.
  // A Ghanaian church keeping its books in dollars gets the usual dollar layout.
  const local = COUNTRY_DEFAULTS[country ?? '']
  const locale = (local?.currency === currency.code && local.locale) || currency.locale

  const format = (amount: number, options: MoneyFormatOptions = {}) => {
    const max = options.maxDecimals ?? currency.decimals
    const min = Math.min(options.minDecimals ?? max, max)
    const parts = new Intl.NumberFormat(locale, {
      style: 'currency',
      currency: currency.code,
      ...(options.compact
        ? { notation: 'compact', minimumFractionDigits: 0, maximumFractionDigits: 1 }
        : { minimumFractionDigits: min, maximumFractionDigits: max }),
    }).formatToParts(amount)

    // Browsers disagree on symbols (GHS is "GH₵" in some, "GHS" in others), so
    // take only the layout from Intl and put in our own symbol.
    return parts.map((part, i) => {
      if (part.type !== 'currency') return part.value
      const next = parts[i + 1]
      const needsGap = /[a-z]$/i.test(currency.symbol) && next?.type === 'integer'
      return needsGap ? `${currency.symbol}\u00A0` : currency.symbol
    }).join('')
  }

  return { currency, format }
}
