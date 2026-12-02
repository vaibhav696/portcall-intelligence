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

export const CHANNEL_LABEL = { vhf: 'VHF radio', phone: 'Phone', email: 'Email', whatsapp: 'WhatsApp', in_person: 'In person', system: 'System' } as const
export const PARTY_LABEL = { master: 'Master', agent: 'Agent', terminal: 'Terminal', pilot: 'Pilot', port_control: 'Port control', system: 'System' } as const
export const SOURCE_LABEL = { manual: 'Entered by hand', email: 'Arrival notice by email', pms: 'Port management system', msw: 'Single Window' } as const
export const CARGO_TYPES = ['container', 'general', 'bulk', 'tanker'] as const

function tzOffsetMs(tz: string, at: number): number {
  const parts = fmt(tz, { year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23' }).formatToParts(new Date(at))
  const n = (t: string) => Number(parts.find((p) => p.type === t)?.value)
  return Date.UTC(n('year'), n('month') - 1, n('day'), n('hour'), n('minute'), n('second')) - Math.floor(at / 1000) * 1000
}

/** Value for a datetime-local input, shown in the port's own time zone. */
export function toPortInput(iso: string | number, tz: string): string {
  const at = +new Date(iso)
  return new Date(at + tzOffsetMs(tz, at)).toISOString().slice(0, 16)
}

/** Reads a datetime-local value as port time and returns an ISO timestamp, or null when empty. */
export function fromPortInput(value: string, tz: string): string | null {
  if (!value) return null
  const guess = Date.parse(`${value}:00Z`)
  if (Number.isNaN(guess)) return null
  return new Date(guess - tzOffsetMs(tz, guess)).toISOString()
}
