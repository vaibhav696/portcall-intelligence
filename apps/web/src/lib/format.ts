import { useCurrentPort } from '../api/hooks'

const cache = new Map<string, Intl.DateTimeFormat>()

function fmt(tz: string, opts: Intl.DateTimeFormatOptions) {
  const key = tz + JSON.stringify(opts)
  let f = cache.get(key)
  if (!f) {
    f = new Intl.DateTimeFormat('en-GB', { timeZone: tz, ...opts })
    cache.set(key, f)
  }
  return f
}

/** Formatters bound to the selected port's time zone. */
export function usePortTime() {
  const tz = useCurrentPort()?.timezone ?? 'Asia/Muscat'
  return {
    tz,
    time: (iso: string | null | undefined) => (iso ? fmt(tz, { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(new Date(iso)) : '–'),
    dayTime: (iso: string | null | undefined) =>
      iso ? fmt(tz, { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(new Date(iso)) : '–',
  }
}

export function duration(min: number | null | undefined): string {
  if (min == null) return '–'
  if (min <= 0) return 'None'
  const h = Math.floor(min / 60)
  const m = min % 60
  return [h ? `${h} h` : '', m ? `${m} m` : ''].filter(Boolean).join(' ')
}

export function signed(min: number): string {
  if (min === 0) return '0 m'
  const s = min > 0 ? '+' : '−'
  return s + duration(Math.abs(min))
}

export const RISK_LABEL = { high: 'High', medium: 'Medium', low: 'Low' } as const
export const RISK_TAG = { high: 'red', medium: 'warm-gray', low: 'green' } as const
