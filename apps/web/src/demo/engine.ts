/**
 * In-browser demo engine.
 *
 * Answers the same routes as the Python API (services/portcall) so the web app can
 * run on a static host such as GitHub Pages. The rules are a direct port of
 * portcall/domain (ETA, berth slots, risk, options) and portcall/service.py
 * (call status, readiness, activity, alerts, messages, decisions). Vessel positions
 * come from the same scenario tracks the Python sample feed is generated from.
 */
import {
  CALLS, CONTACTS, DAY_START_MINUTE, PORTS, READINESS, TZ_OFFSET_MIN,
  type CallSpec, type Channel, type Party, type PortSpec, type ReadinessSpec, type Source,
} from './scenario'

const MIN = 60_000
const H = 60 * MIN
const EARTH_NM = 3440.065
const PILOTAGE = 40 * MIN
const WINDOW_LEAD = 30 * MIN
const STEP_MIN = 6
const FIX_WINDOW = 3 * H
const SPEED_WINDOW = H
const SPEED = 10 // scenario minutes per real minute
const ROLES = ['port_authority', 'shipping_agent', 'terminal_operator', 'marine'] as const
type Role = (typeof ROLES)[number]
const DEMO_AGENT = 'Sample Agency'
const SYSTEMS = ['ais', 'weather', 'pms', 'tos', 'marine', 'msw']
const CHANNELS: Channel[] = ['vhf', 'phone', 'email', 'whatsapp', 'in_person', 'system']
const PARTIES: Party[] = ['master', 'agent', 'terminal', 'pilot', 'port_control', 'system']
const CARGO = ['container', 'general', 'bulk', 'tanker']
/** What each role may report when logging an update. */
const KINDS_BY_ROLE: Record<Role, string[]> = {
  port_authority: ['eta', 'arrived', 'finish', 'departed', 'note'],
  marine: ['eta', 'arrived', 'departed', 'note'],
  shipping_agent: ['eta', 'note'],
  terminal_operator: ['finish', 'note'],
}
const ROLE_LABEL: Record<Role, string> = { port_authority: 'Port Authority', shipping_agent: 'Shipping Agent', terminal_operator: 'Terminal Operator', marine: 'Marine Department' }
const CHANNEL_LABEL: Record<Channel, string> = { vhf: 'VHF', phone: 'phone', email: 'email', whatsapp: 'WhatsApp', in_person: 'in person', system: 'system' }
const PARTY_LABEL: Record<Party, string> = { master: 'Master', agent: 'Agent', terminal: 'Terminal', pilot: 'Pilot', port_control: 'Port control', system: 'System' }
const LEVELS = ['Logbook port', 'Planned port', 'Connected port', 'Single Window port']

export class DemoError extends Error {
  status: number
  constructor(status: number, message: string) {
    super(message)
    this.status = status
  }
}

// ---------- geometry ----------
const rad = (d: number) => (d * Math.PI) / 180
const deg = (r: number) => (r * 180) / Math.PI
function haversineNm(lat1: number, lon1: number, lat2: number, lon2: number) {
  const p1 = rad(lat1), p2 = rad(lat2), dp = p2 - p1, dl = rad(lon2 - lon1)
  const a = Math.sin(dp / 2) ** 2 + Math.cos(p1) * Math.cos(p2) * Math.sin(dl / 2) ** 2
  return 2 * EARTH_NM * Math.asin(Math.sqrt(a))
}
function destination(lat: number, lon: number, bearing: number, distNm: number): [number, number] {
  const d = distNm / EARTH_NM, b = rad(bearing), p1 = rad(lat), l1 = rad(lon)
  const p2 = Math.asin(Math.sin(p1) * Math.cos(d) + Math.cos(p1) * Math.sin(d) * Math.cos(b))
  const l2 = l1 + Math.atan2(Math.sin(b) * Math.sin(d) * Math.cos(p1), Math.cos(d) - Math.sin(p1) * Math.sin(p2))
  return [deg(p2), ((deg(l2) + 540) % 360) - 180]
}

// ---------- tracks ----------
function distanceToGo(c: CallSpec, minute: number) {
  const legs = c.track!.legs, arrive = c.arrive!
  let dist = 0
  legs.forEach(([start, sog], i) => {
    const end = i + 1 < legs.length ? legs[i + 1][0] : arrive
    const lo = Math.max(minute, i ? start : -10_000), hi = Math.min(end, arrive)
    if (hi > lo) dist += (sog * (hi - lo)) / 60
  })
  return dist
}
function speedAt(c: CallSpec, minute: number) {
  let sog = c.track!.legs[0][1]
  for (const [start, s] of c.track!.legs) if (minute >= start) sog = s
  return sog
}
const firstMinute = (c: CallSpec) => c.arrive! - (c.track!.history ?? 600)

interface Fix { ts: number; lat: number; lon: number; sog: number }

// ---------- ETA (port of domain/eta.py) ----------
interface EtaResult { eta: number; confidence: number; distance: number }
function predictEta(fixes: Fix[], pilot: [number, number]): EtaResult | null {
  if (!fixes.length) return null
  const last = fixes[fixes.length - 1]
  const dist = haversineNm(last.lat, last.lon, pilot[0], pilot[1])
  const speeds = fixes.filter((f) => last.ts - f.ts <= SPEED_WINDOW && f.sog >= 0.5).map((f) => f.sog)
  if (!speeds.length) return null
  const mean = speeds.reduce((a, b) => a + b, 0) / speeds.length
  const sd = speeds.length > 1 ? Math.sqrt(speeds.reduce((a, s) => a + (s - mean) ** 2, 0) / speeds.length) : 0
  const hours = dist / mean
  const confidence = Math.min(180, Math.round(8 + 5 * hours + 120 * (sd / mean)))
  return { eta: last.ts + hours * H, confidence, distance: Math.round(dist * 100) / 100 }
}

// ---------- planning (port of domain/planning.py) ----------
interface Win { callId: number; berth: string; start: number; end: number }
/** A what-if scenario applied on top of the live plan. Nothing in it is saved. */
interface Sim { etaShift: Map<number, number>; releaseShift: Map<number, number>; extraWins: Win[] }
export interface WhatIfChange { type: 'delay' | 'release' | 'close_berth'; call_id?: number; minutes?: number; berth?: string; start_in_minutes?: number; hours?: number }
interface Opt {
  key: string; kind: 'berth' | 'hold' | 'window'; title: string; detail: string; wait_min: number
  berth: string | null; start: number | null; window_from: number | null; window_to: number | null
  recommended: boolean; checks: string[]
}
function earliestSlot(windows: Win[], berth: string, at: number, dur: number, exclude?: number) {
  const busy = windows.filter((w) => w.berth === berth && w.callId !== exclude).sort((a, b) => a.start - b.start)
  let t = at, moved = true
  while (moved) {
    moved = false
    for (const w of busy) if (w.start < t + dur && w.end > t) { t = w.end; moved = true }
  }
  return t
}
const minutes = (ms: number) => Math.round(ms / MIN)
function riskLevel(delta: number, wait: number, thr: number) {
  if (wait >= 120 || Math.abs(delta) >= thr) return 'high'
  if (wait >= 30 || Math.abs(delta) >= 60) return 'medium'
  return 'low'
}
function hhmm(ms: number) {
  const d = new Date(ms + TZ_OFFSET_MIN * MIN)
  return `${String(d.getUTCHours()).padStart(2, '0')}:${String(d.getUTCMinutes()).padStart(2, '0')}`
}
/** Drops the internal port code from a record before it is returned. */
function withoutPort<T extends { port: string }>(r: T): Omit<T, 'port'> {
  const out: Partial<T> = { ...r }
  delete out.port
  return out as Omit<T, 'port'>
}
const short = (vessel: string) => vessel.replace(/^MV (Sample )?/, '')
function slug(text: string) {
  return text.toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '').slice(0, 40) || 'item'
}
/** Stable per-call link token, so a shared link opens the same call on any device running the demo. */
function tokenFor(ref: string) {
  let h = 2166136261
  for (const ch of ref) h = Math.imul(h ^ ch.charCodeAt(0), 16777619)
  return `${slug(ref).replace(/_/g, '')}${(h >>> 0).toString(36)}`
}
function text(v: unknown, field: string, max: number, required = true): string {
  const s = typeof v === 'string' ? v.trim() : ''
  if (required && !s) throw new DemoError(422, `${field} is required.`)
  if (s.length > max) throw new DemoError(422, `${field} must be at most ${max} characters.`)
  return s
}
function num(v: unknown, field: string, lo: number, hi: number): number {
  const n = Number(v)
  if (!Number.isFinite(n) || n < lo || n > hi) throw new DemoError(422, `${field} must be between ${lo} and ${hi}.`)
  return n
}
function time(v: unknown, field: string): number {
  const t = typeof v === 'string' ? Date.parse(v) : NaN
  if (Number.isNaN(t)) throw new DemoError(422, `${field} must be a date and time.`)
  return t
}

// ---------- state ----------
interface Update { id: number; at: number; kind: string; channel: Channel; party: Party; text: string; by: string }
interface Call {
  id: number; spec: CallSpec; port: string; ref: string; source: Source; token: string
  status: 'expected' | 'arrived' | 'alongside' | 'departed'
  reported: number; plannedBerth: string | null; plannedStart: number | null
  release: [number, number] | null; releaseSource: 'tos' | 'reported' | null
  actualArrival: number | null; agreedFrom: number | null; agreedTo: number | null
  ready: Map<string, { at: number; by: string }>; updates: Update[]
}
interface Contact { id: number; port: string; name: string; organisation: string; role: Role; channel: 'email' | 'sms' | 'whatsapp'; address: string }
interface Port { spec: PortSpec; integrations: Record<string, boolean>; threshold: number; readiness: ReadinessSpec[]; seq: number }
interface Decision { callId: number; option_key: string; title: string; option: Opt; accepted: boolean; reason: string | null; at: number }
interface Alert { id: number; port: string; call_id: number | null; kind: string; severity: 'critical' | 'warning' | 'info'; title: string; body: string; audience: string[]; created_at: number; dedupe: string | null; acks: Set<string> }
interface Message { id: number; port: string; at: number; channel: Contact['channel']; to: string; name: string; organisation: string; subject: string; body: string; call_id: number | null; link: string | null }

class Engine {
  realAnchor = Date.now()
  dayStart: number
  scenarioAnchor: number
  ports = new Map<string, Port>()
  calls: Call[] = []
  decisions: Decision[] = []
  alerts: Alert[] = []
  contacts: Contact[] = []
  outbox: Message[] = []
  next = { alert: 1, update: 1, contact: 1, message: 1 }

  constructor() {
    const local = Date.now() + TZ_OFFSET_MIN * MIN
    this.dayStart = Math.floor(local / (24 * H)) * 24 * H - TZ_OFFSET_MIN * MIN
    this.scenarioAnchor = this.at(DAY_START_MINUTE)
    for (const p of PORTS) {
      const integrations: Record<string, boolean> = {}
      for (const s of SYSTEMS) integrations[s] = p.systems.includes(s)
      this.ports.set(p.code, { spec: p, integrations, threshold: 120, readiness: READINESS.map((r) => ({ ...r })), seq: 600 })
    }
    for (const c of CONTACTS) this.contacts.push({ id: this.next.contact++, ...c })
    const before = this.at(DAY_START_MINUTE - 60)
    this.calls = CALLS.map((c, i) => {
      const port = this.ports.get(c.port)!
      const call: Call = {
        id: i + 1, spec: c, port: c.port, ref: c.ref, source: c.source, token: tokenFor(c.ref), status: c.status ?? 'expected',
        reported: this.at(c.declared), plannedBerth: c.berth ?? null, plannedStart: c.berthStart != null ? this.at(c.berthStart) : null,
        release: c.release ? [this.at(c.release[0]), this.at(c.release[1])] : null,
        releaseSource: c.release ? (port.integrations.tos ? 'tos' : 'reported') : null,
        actualArrival: c.status === 'alongside' ? this.at(c.declared) : null, agreedFrom: null, agreedTo: null,
        ready: new Map(), updates: [],
      }
      const pending = new Set(c.pending ?? [])
      const doneByDefault: Record<string, boolean> = {
        arrival_notice: true, documents: true, berth_confirmed: !!c.berth, pilot_booked: true,
        arrival_recorded: c.status === 'alongside', departure_cleared: false,
      }
      for (const r of port.readiness) {
        if (doneByDefault[r.key] && !pending.has(r.key)) call.ready.set(r.key, { at: before, by: r.owner === 'shipping_agent' ? 'Shipping Agent' : ROLE_LABEL[r.owner] })
      }
      const created = c.source === 'msw' ? `Synced from the Single Window: SCN ${c.ref}.` : c.source === 'pms' ? 'Created from the port management system.' : null
      if (created) this.log(call, 'created', 'system', 'system', created, 'System', this.at(Math.min(c.declared, DAY_START_MINUTE) - 600))
      for (const l of c.log ?? []) this.log(call, 'note', l.channel, l.party, l.text, PARTY_LABEL[l.party], this.at(l.at))
      return call
    })
  }

  at(minute: number) { return this.dayStart + minute * MIN }
  minuteOf(ms: number) { return (ms - this.dayStart) / MIN }
  now() { return this.scenarioAnchor + (Date.now() - this.realAnchor) * SPEED }
  has(p: Port, s: string) { return !!p.integrations[s] }
  planning(p: Port) { return p.spec.berths.length > 0 }
  level(p: Port): 0 | 1 | 2 | 3 {
    if (this.has(p, 'msw')) return 3
    if (this.has(p, 'pms') || this.has(p, 'tos')) return 2
    return this.planning(p) ? 1 : 0
  }

  log(c: Call, kind: string, channel: Channel, party: Party, text: string, by: string, at = this.now()) {
    c.updates.push({ id: this.next.update++, at, kind, channel, party, text, by })
  }

  fixes(c: Call, upTo: number): Fix[] {
    const s = c.spec
    if (!s.track || s.arrive == null) return []
    const p = this.ports.get(c.port)!.spec
    const first = firstMinute(s), last = Math.min(this.minuteOf(upTo), s.arrive), from = Math.max(first, this.minuteOf(upTo - FIX_WINDOW))
    const out: Fix[] = []
    for (let m = first; m <= last; m += STEP_MIN) {
      if (m < from) continue
      const [lat, lon] = destination(p.pilot[0], p.pilot[1], s.track.bearing, distanceToGo(s, m))
      out.push({ ts: this.at(m), lat, lon, sog: speedAt(s, m) })
    }
    return out
  }
  predictAt(c: Call, t: number) { return predictEta(this.fixes(c, t), this.ports.get(c.port)!.spec.pilot) }

  // ---------- views (port of service.port_view) ----------
  windows(calls: Call[], sim?: Sim): Win[] {
    return calls.filter((c) => c.plannedBerth && c.plannedStart != null).map((c) => ({
      callId: c.id, berth: c.plannedBerth!, start: c.plannedStart!,
      end: (c.release ? c.release[1] : c.plannedStart! + c.spec.ops * MIN) + (sim?.releaseShift.get(c.id) ?? 0),
    }))
  }
  latestDecision(id: number) { return [...this.decisions].reverse().find((d) => d.callId === id) ?? null }

  view(portCode: string, now = this.now(), sim?: Sim) {
    const port = this.ports.get(portCode)!
    const calls = this.calls.filter((c) => c.port === portCode && c.status !== 'departed')
    const planning = this.planning(port), ais = this.has(port, 'ais')
    const windows = planning ? [...this.windows(calls, sim), ...(sim?.extraWins ?? [])] : []
    return calls.map((c) => {
      let eta = c.reported, conf: number | null = null, dist: number | null = null, source: 'ais' | 'reported' | 'actual' = 'reported'
      if ((c.status === 'arrived' || c.status === 'alongside') && c.actualArrival != null) { eta = c.actualArrival; conf = 0; dist = 0; source = 'actual' }
      else if (ais) { const p = this.predictAt(c, now); if (p) { eta = p.eta; conf = p.confidence; dist = p.distance; source = 'ais' } }
      if (c.status === 'expected' && sim?.etaShift.has(c.id)) eta += sim.etaShift.get(c.id)!
      const delta = c.status === 'expected' ? minutes(eta - c.reported) : 0
      const berth = planning && c.plannedBerth ? c.plannedBerth : null
      let ready: number | null = null, wait = 0, conflict = false, until: number | null = null
      const ops = c.spec.ops * MIN
      const waiting = c.status === 'expected' || c.status === 'arrived'
      if (planning && waiting) {
        const atBerth = c.status === 'arrived' ? Math.max(eta + PILOTAGE, now) : eta + PILOTAGE
        if (berth) {
          ready = earliestSlot(windows, berth, atBerth, ops, c.id)
          wait = minutes(ready - atBerth)
          if (c.plannedStart != null) {
            const firstFree = earliestSlot(windows, berth, c.plannedStart, ops, c.id)
            conflict = firstFree > c.plannedStart
            until = conflict ? firstFree : null
          }
        } else if (c.status === 'arrived') {
          wait = Math.max(0, minutes(now - (eta + PILOTAGE))) // at anchor with no berth planned
        }
      }
      const dec = this.latestDecision(c.id)
      const risk = c.status === 'alongside' ? 'low' : riskLevel(delta, wait, port.threshold)
      const settled = !!dec && dec.accepted && !conflict && wait < 30
      const needs = conflict || wait >= 30 || (planning && waiting && !berth) || (Math.abs(delta) >= port.threshold && !berth)
      let options: Opt[] = []
      if (planning && waiting && needs && !settled) {
        options = this.recommend(c, port, c.status === 'expected' ? eta : Math.max(eta, now - PILOTAGE), berth, ops, windows)
      }
      return { call: c, eta, conf, dist, source, delta, berth, ready, wait, conflict, until, risk: risk as 'high' | 'medium' | 'low', dec, options }
    })
  }

  recommend(c: Call, port: Port, etaPilot: number, planned: string | null, ops: number, windows: Win[]): Opt[] {
    const etaBerth = etaPilot + PILOTAGE
    const checks = ['Berth length', 'Draught', 'Cargo type', ...(this.has(port, 'marine') ? ['Pilot and tug availability'] : [])]
    const opts: Opt[] = []
    for (const b of port.spec.berths) {
      if (!(c.spec.loa <= b.loa && c.spec.draught <= b.draught && b.cargo.includes(c.spec.cargo))) continue
      const slot = earliestSlot(windows, b.code, etaBerth, ops, c.id)
      const wait = minutes(slot - etaBerth)
      let title: string, kind: Opt['kind'], detail: string
      if (b.code === planned) {
        if (wait === 0) { title = `Keep Berth ${b.code} as planned`; kind = 'berth' } else { title = `Hold for Berth ${b.code} until ${hhmm(slot)}`; kind = 'hold' }
        detail = `Berthing at ${hhmm(slot)}. No change to the berth plan.`
      } else {
        title = `${planned ? 'Reassign to' : 'Plan'} Berth ${b.code} from ${hhmm(slot)}`; kind = 'berth'
        detail = `Berth ${b.code} is free for ${Math.floor(minutes(ops) / 60)} h ${minutes(ops) % 60} m from ${hhmm(slot)}.`
      }
      opts.push({ key: `berth:${b.code}`, kind, title, detail, wait_min: wait, berth: b.code, start: slot, window_from: null, window_to: null, recommended: false, checks })
    }
    const pl = opts.find((o) => o.berth === planned)
    if (pl && pl.wait_min >= 120 && pl.start != null) {
      const wf = pl.start - PILOTAGE - WINDOW_LEAD, wt = pl.start - PILOTAGE
      opts.push({ key: 'window', kind: 'window', title: 'Share an adjusted arrival window',
        detail: `Ask the agent to reach the pilot station between ${hhmm(wf)} and ${hhmm(wt)}. Needs the agent's acknowledgement.`,
        wait_min: 30, berth: planned, start: pl.start, window_from: wf, window_to: wt, recommended: false, checks: [...checks, 'Agent acknowledgement'] })
    }
    opts.sort((a, b) => a.wait_min - b.wait_min || Number(a.berth !== planned) - Number(b.berth !== planned) || Number(a.kind === 'window') - Number(b.kind === 'window'))
    const top = opts.slice(0, 3)
    if (top.length) top[0].recommended = true
    return top
  }

  // ---------- alerts and messages to people outside the app ----------
  link(c: Call | null) {
    if (!c) return null
    const base = typeof window !== 'undefined' ? `${window.location.origin}${import.meta.env.BASE_URL}` : '/'
    return `${base}#/share/${c.token}`
  }

  addAlert(port: string, call: Call | null, kind: string, severity: Alert['severity'], title: string, body: string, audience: string[], dedupe: string | null, now: number) {
    if (dedupe && this.alerts.some((a) => a.dedupe === dedupe)) return
    this.alerts.push({ id: this.next.alert++, port, call_id: call?.id ?? null, kind, severity, title, body, audience, created_at: now, dedupe, acks: new Set() })
    // People without an account get the same news by email, SMS or WhatsApp, with a link to the call.
    for (const ct of this.contacts) {
      if (ct.port !== port || !audience.includes(ct.role)) continue
      if (ct.role === 'shipping_agent' && call && ct.organisation !== call.spec.agent) continue
      this.outbox.push({ id: this.next.message++, port, at: now, channel: ct.channel, to: ct.address, name: ct.name, organisation: ct.organisation,
        subject: title, body, call_id: call?.id ?? null, link: this.link(call) })
    }
  }

  lastRefresh = 0

  /** Advance the scenario to now in 10-minute steps, so a sleeping tab never skips a berthing or an alert. */
  refresh() {
    const now = this.now()
    if (!this.lastRefresh) this.lastRefresh = this.scenarioAnchor - 10 * MIN
    while (this.lastRefresh + 10 * MIN < now) {
      this.lastRefresh += 10 * MIN
      this.step(this.lastRefresh)
    }
    this.step(now)
    this.lastRefresh = now
  }

  step(now: number) {
    for (const c of this.calls) {
      if (c.status === 'expected' && c.spec.arrive != null && now >= this.at(c.spec.arrive)) {
        const port = this.ports.get(c.port)!
        this.arrive(c, this.at(c.spec.arrive), now,
          this.has(port, 'ais') ? ['system', 'system', 'AIS: reached the pilot boarding point.'] : ['vhf', 'master', 'Master on VHF: at the pilot boarding point.'])
      }
    }
    for (const code of this.ports.keys()) {
      const port = this.ports.get(code)!
      const planning = this.planning(port)
      const active = this.calls.filter((c) => c.port === code && c.status !== 'departed')
      const windows = planning ? this.windows(active) : []
      for (const v of this.view(code, now)) {
        const c = v.call
        const plannedBefore = c.plannedStart
        if (c.status === 'arrived') {
          const atBerth = c.actualArrival! + PILOTAGE
          // With a berth plan, a ship with no berth waits at anchor until someone plans one.
          const start = v.berth ? earliestSlot(windows, v.berth, atBerth, c.spec.ops * MIN, c.id) : planning ? null : atBerth
          if (start != null && now >= start) {
            c.status = 'alongside'
            if (c.plannedBerth) c.plannedStart = start
            this.log(c, 'system', 'system', 'system', v.berth ? `All fast at Berth ${v.berth}.` : 'Alongside.', 'System', start)
          }
        } else if (c.status === 'alongside' && c.plannedStart != null) {
          const end = c.release ? c.release[1] : c.plannedStart + c.spec.ops * MIN
          if (now >= end) { c.status = 'departed'; this.log(c, 'departed', 'system', 'system', 'Left the berth.', 'System', end) }
        }
        if (c.status === 'expected' && v.source === 'ais' && Math.abs(v.delta) >= port.threshold) {
          this.addAlert(code, c, 'eta_change', 'warning', `ETA changed: ${c.spec.vessel}`,
            `AIS predicts arrival at ${hhmm(v.eta)}, against ${hhmm(c.reported)} reported.${c.spec.cause ? ` ${c.spec.cause}.` : ''}`,
            ['port_authority', 'shipping_agent', 'marine'], `eta:${c.id}:${c.reported}:${v.delta > 0 ? 'late' : 'early'}`, now)
        }
        if (v.conflict && v.until != null && plannedBefore != null && c.status !== 'alongside') {
          this.addAlert(code, c, 'berth_conflict', 'critical', `Berth conflict: ${c.spec.vessel}`,
            `Berth ${v.berth} is planned from ${hhmm(plannedBefore)} but is predicted free only at ${hhmm(v.until)}. Options are ready.`,
            ['port_authority', 'terminal_operator', 'shipping_agent'], `conflict:${c.id}:${v.berth}:${plannedBefore}`, now)
        }
      }
    }
  }

  arrive(c: Call, at: number, now: number, [channel, party, note]: [Channel, Party, string]) {
    c.status = 'arrived'; c.actualArrival = at
    this.log(c, 'arrived', channel, party, note, PARTY_LABEL[party], at)
    this.addAlert(c.port, c, 'arrived', 'info', `Arrived: ${c.spec.vessel}`,
      `At the pilot boarding point at ${hhmm(at)} (reported ${hhmm(c.reported)}).`, ['port_authority', 'shipping_agent', 'marine'], `arrived:${c.id}`, now)
  }

  // ---------- API ----------
  handle(method: string, path: string, role: string, body: Record<string, unknown> | null): unknown {
    this.refresh()
    const r = role as Role
    const sees = (c: Call) => role !== 'shipping_agent' || c.spec.agent === DEMO_AGENT
    const getPort = (code: string) => { const p = this.ports.get(code); if (!p) throw new DemoError(404, `No port with code ${code}.`); return p }
    const getCall = (id: string) => {
      const c = this.calls.find((x) => x.id === Number(id))
      if (!c || !sees(c)) throw new DemoError(404, 'Port call not found.')
      return c
    }
    const pa = () => { if (role !== 'port_authority') throw new DemoError(403, 'Only a Port Authority user can do this.') }
    const iso = (ms: number | null) => (ms == null ? null : new Date(ms).toISOString())
    let m: RegExpMatchArray | null

    if ((m = path.match(/^\/share\/(\w+)$/)) && method === 'GET') return this.shared(m[1])
    if (method === 'GET' && path === '/ports') return [...this.ports.values()].map((p) => this.portOut(p))
    if ((m = path.match(/^\/ports\/(\w+)$/))) {
      const p = getPort(m[1])
      if (method === 'PATCH') {
        pa()
        const v = Number(body?.eta_threshold_minutes)
        if (!(v >= 30 && v <= 480)) throw new DemoError(422, 'The ETA threshold must be between 30 and 480 minutes.')
        p.threshold = v
      }
      return this.portOut(p)
    }
    if ((m = path.match(/^\/ports\/(\w+)\/integrations\/(\w+)$/)) && method === 'PUT') {
      pa()
      const p = getPort(m[1])
      if (!SYSTEMS.includes(m[2])) throw new DemoError(404, `Unknown system ${m[2]}.`)
      p.integrations[m[2]] = !!body?.enabled
      return this.portOut(p)
    }
    if ((m = path.match(/^\/ports\/(\w+)\/readiness$/)) && method === 'PUT') { pa(); return this.setReadinessItems(getPort(m[1]), body?.items) }
    if ((m = path.match(/^\/ports\/(\w+)\/summary$/))) {
      const p = getPort(m[1]), views = this.view(m[1]).filter((v) => sees(v.call)), planning = this.planning(p)
      return {
        now: iso(this.now()), calls: views.length,
        material_eta_changes: views.filter((v) => Math.abs(v.delta) >= p.threshold).length,
        conflicts: planning ? views.filter((v) => v.conflict).length : null,
        waiting_minutes: planning ? views.reduce((a, v) => a + v.wait, 0) : null,
        open_alerts: this.alertsFor(m[1], role, sees).filter((a) => !a.acknowledged).length,
      }
    }
    if ((m = path.match(/^\/ports\/(\w+)\/calls$/))) {
      const p = getPort(m[1])
      if (method === 'POST') return this.addCall(p, r, body ?? {})
      const order = { high: 0, medium: 1, low: 2 }
      return this.view(m[1]).filter((v) => sees(v.call))
        .sort((a, b) => Number(a.call.status === 'alongside') - Number(b.call.status === 'alongside') || order[a.risk] - order[b.risk] || a.eta - b.eta)
        .map((v) => this.callOut(v, p))
    }
    if ((m = path.match(/^\/calls\/(\d+)$/))) {
      const c = getCall(m[1])
      if (c.status === 'departed') throw new DemoError(404, 'This call has departed.')
      return this.detail(c)
    }
    if ((m = path.match(/^\/calls\/(\d+)\/decisions$/)) && method === 'POST') {
      pa()
      return this.decide(getCall(m[1]).id, String(body?.option_key ?? ''), !!body?.accept, (body?.reason as string) ?? null)
    }
    if ((m = path.match(/^\/calls\/(\d+)\/updates$/)) && method === 'POST') return this.logUpdate(getCall(m[1]), r, body ?? {})
    if ((m = path.match(/^\/calls\/(\d+)\/readiness\/(\w+)$/)) && method === 'PUT') return this.setReady(getCall(m[1]), m[2], !!body?.done, r)
    if ((m = path.match(/^\/calls\/(\d+)\/berth$/)) && method === 'PUT') {
      pa()
      const c = getCall(m[1])
      const problem = this.assign(c, String(body?.berth ?? ''), time(body?.start, 'Start'), 'Port Authority')
      if (problem) throw new DemoError(422, problem)
      return this.detail(c)
    }
    if ((m = path.match(/^\/ports\/(\w+)\/berth-plan$/)) && method === 'POST') { pa(); return this.importPlan(getPort(m[1]), body?.rows) }
    if ((m = path.match(/^\/ports\/(\w+)\/schedule$/))) return this.schedule(getPort(m[1]), sees)
    if ((m = path.match(/^\/ports\/(\w+)\/positions$/))) return this.positions(getPort(m[1]), sees)
    if ((m = path.match(/^\/ports\/(\w+)\/alerts$/))) { getPort(m[1]); return this.alertsFor(m[1], role, sees) }
    if ((m = path.match(/^\/alerts\/(\d+)\/ack$/)) && method === 'POST') {
      const a = this.alerts.find((x) => x.id === Number(m![1]))
      if (!a) throw new DemoError(404, 'Alert not found.')
      a.acks.add(role)
      return undefined
    }
    if ((m = path.match(/^\/ports\/(\w+)\/contacts$/))) {
      pa()
      const p = getPort(m[1])
      if (method === 'POST') return this.addContact(p, body ?? {})
      return this.contacts.filter((c) => c.port === p.spec.code).map(withoutPort)
    }
    if ((m = path.match(/^\/contacts\/(\d+)$/)) && method === 'DELETE') {
      pa()
      const i = this.contacts.findIndex((c) => c.id === Number(m![1]))
      if (i < 0) throw new DemoError(404, 'Contact not found.')
      this.contacts.splice(i, 1)
      return undefined
    }
    if ((m = path.match(/^\/ports\/(\w+)\/outbox$/))) {
      pa()
      getPort(m[1])
      return this.outbox.filter((o) => o.port === m![1]).sort((a, b) => b.at - a.at || b.id - a.id).slice(0, 200)
        .map((o) => ({ ...withoutPort(o), at: iso(o.at) }))
    }
    if (path === '/insights/accuracy') return this.accuracy()
    if ((m = path.match(/^\/ports\/(\w+)\/whatif$/)) && method === 'POST') return this.whatif(getPort(m[1]), (body?.changes as WhatIfChange[]) ?? [], sees)
    throw new DemoError(404, `No route ${method} ${path} in the demo.`)
  }

  portOut(p: Port) {
    const has = (s: string) => this.has(p, s), planning = this.planning(p), level = this.level(p)
    return {
      code: p.spec.code, name: p.spec.name, timezone: 'Asia/Muscat', eta_threshold_minutes: p.threshold,
      level, level_name: LEVELS[level], reference_label: has('msw') ? 'SCN' : 'Reference',
      integrations: SYSTEMS.map((system) => ({ system, enabled: !!p.integrations[system] })),
      features: {
        predicted_eta: has('ais'), berth_planner: planning, berth_conflicts: planning, release_forecast: has('tos'),
        nautical_checks: has('marine'), congestion: planning, msw_terms: has('msw'),
      },
      readiness_items: p.readiness.map((r) => ({ ...r })),
      berths: p.spec.berths.map((b) => ({ code: b.code, max_loa_m: b.loa, max_draught_m: b.draught, cargo_types: b.cargo })),
    }
  }

  reason(v: ReturnType<Engine['view']>[number], p: Port) {
    const c = v.call, thr = p.threshold
    if (c.status === 'alongside') return v.berth ? `Alongside Berth ${v.berth}` : 'Alongside'
    if (c.status === 'arrived') {
      if (v.berth && v.wait) return `Waiting for Berth ${v.berth}, ready ${hhmm(v.ready!)}`
      if (!v.berth && this.planning(p)) return v.wait ? `At anchor for ${Math.floor(v.wait / 60)} h ${v.wait % 60} m, no berth planned` : 'At anchor, no berth planned'
      return 'Arrived at the pilot station'
    }
    if (v.conflict) return `Berth ${v.berth} busy until ${hhmm(v.until!)}, expected wait ${Math.floor(v.wait / 60)} h ${v.wait % 60} m`
    if (Math.abs(v.delta) >= thr) return `ETA ${v.delta > 0 ? '+' : '-'}${Math.floor(Math.abs(v.delta) / 60)} h ${Math.abs(v.delta) % 60} m against reported`
    if (!v.berth && this.planning(p)) return 'No berth planned yet'
    if (v.wait) return `Expected wait ${v.wait} m at Berth ${v.berth}`
    if (v.dec?.accepted) return `Plan confirmed: ${v.dec.title}`
    return 'On plan'
  }

  readiness(c: Call) {
    const items = this.ports.get(c.port)!.readiness
    const done = items.filter((i) => c.ready.has(i.key)).length
    return { done, total: items.length, next: items.find((i) => !c.ready.has(i.key))?.label ?? null }
  }

  callOut(v: ReturnType<Engine['view']>[number], p: Port) {
    const c = v.call, s = c.spec, d = v.dec, iso = (ms: number | null) => (ms == null ? null : new Date(ms).toISOString())
    return {
      id: c.id, reference: c.ref, source: c.source, vessel: s.vessel, imo: s.imo, mmsi: s.mmsi ?? 0, ship_type: s.shipType, agent: s.agent, cargo_type: s.cargo,
      status: c.status, reported_eta: iso(c.reported), predicted_eta: iso(v.eta), eta_source: v.source, confidence_min: v.conf, distance_nm: v.dist, delta_min: v.delta,
      berth: v.berth, planned_berth_start: v.berth ? iso(c.plannedStart) : null, berth_ready: iso(v.ready), wait_min: v.wait,
      conflict: v.conflict, conflict_until: iso(v.until), risk: v.risk, reason: this.reason(v, p),
      readiness: this.readiness(c), has_options: v.options.length > 0,
      decision: d ? { option_key: d.option_key, title: d.title, accepted: d.accepted, reason: d.reason, decided_by: 'Port Authority', decided_at: iso(d.at) } : null,
    }
  }

  detail(c: Call) {
    const p = this.ports.get(c.port)!, now = this.now()
    const v = this.view(c.port, now).find((x) => x.call.id === c.id)!
    const iso = (ms: number | null) => (ms == null ? null : new Date(ms).toISOString())
    const hist: { predicted_at: string; eta: string; confidence_min: number }[] = []
    if (this.has(p, 'ais') && c.spec.track && c.spec.arrive != null) {
      const end = Math.min(now, this.at(c.spec.arrive) - MIN), start = Math.max(now - 12 * H, this.at(firstMinute(c.spec)) + 6 * MIN)
      for (let t = start; t <= end; t += 15 * MIN) {
        const r = this.predictAt(c, t)
        if (r) hist.push({ predicted_at: iso(t)!, eta: iso(r.eta)!, confidence_min: r.confidence })
      }
    }
    const planSource = this.has(p, 'pms') ? 'PMS' : 'berth plan'
    const from = { manual: 'reported by the agent', email: 'arrival notice by email', pms: 'port management system', msw: 'Single Window' }[c.source]
    const tl: { label: string; detail: string; state: 'done' | 'pending' | 'blocked' | 'future' }[] = [
      { label: 'Arrival notice', detail: `ETA ${hhmm(c.reported)} · ${from}`, state: 'done' },
    ]
    const arrived = c.status !== 'expected'
    const how = arrived ? 'Actual' : v.source === 'ais' ? 'Predicted' : 'Reported'
    tl.push({ label: 'Pilot boarding point', detail: `${how} ${hhmm(v.eta)}${!arrived && v.conf ? ` ±${v.conf} m` : ''} · ${v.source === 'ais' ? 'AIS' : arrived ? 'logged' : 'no AIS'}`, state: arrived ? 'done' : 'future' })
    if (v.berth && c.plannedStart != null) {
      tl.push(v.conflict ? { label: `Berthing planned ${hhmm(c.plannedStart)}`, detail: `Berth ${v.berth} busy until ${hhmm(v.until!)} · ${planSource}`, state: 'blocked' }
        : { label: `Berthing ${hhmm(Math.max(c.plannedStart, v.ready ?? c.plannedStart))}`, detail: `Berth ${v.berth} · ${planSource}`, state: c.status === 'alongside' ? 'done' : 'future' })
    } else if (this.planning(p)) {
      tl.push({ label: 'Berth', detail: 'Not planned yet', state: 'pending' })
    }
    if (c.release) tl.push({ label: 'Berth free', detail: `Expected ${hhmm(c.release[0])} to ${hhmm(c.release[1])} · ${c.releaseSource === 'tos' ? 'TOS' : 'reported by the terminal'}`, state: 'pending' })
    tl.push({ label: 'Departure', detail: c.ready.has('departure_cleared') ? 'Cleared to depart' : 'Not cleared yet', state: 'future' })
    return {
      ...this.callOut(v, p), cause_note: c.spec.cause ?? null, loa_m: c.spec.loa, draught_m: c.spec.draught,
      release_from: iso(c.release?.[0] ?? null), release_to: iso(c.release?.[1] ?? null), release_source: c.releaseSource,
      agreed_window_from: iso(c.agreedFrom), agreed_window_to: iso(c.agreedTo), eta_history: hist, timeline: tl,
      options: v.options.map((o) => ({ ...o, start: iso(o.start), window_from: iso(o.window_from), window_to: iso(o.window_to) })),
      readiness_items: p.readiness.map((i) => { const d = c.ready.get(i.key); return { ...i, done: !!d, done_at: iso(d?.at ?? null), done_by: d?.by ?? null } }),
      updates: [...c.updates].sort((a, b) => b.at - a.at || b.id - a.id).map((u) => ({ ...u, at: iso(u.at) })),
      share_token: c.token,
    }
  }

  decide(id: number, key: string, accept: boolean, reason: string | null) {
    const c = this.calls.find((x) => x.id === id)
    if (!c) throw new DemoError(409, 'Port call not found.')
    const now = this.now()
    const v = this.view(c.port, now).find((x) => x.call.id === id)
    const opt = v?.options.find((o) => o.key === key)
    if (!opt) throw new DemoError(409, 'This option is no longer available. Reload the call to see current options.')
    if (!accept && !reason) throw new DemoError(409, 'Give a reason when rejecting a recommendation.')
    if (opt.start == null && accept) throw new DemoError(409, 'This option has no berth time.')
    if (accept) {
      c.plannedBerth = opt.berth; c.plannedStart = opt.start
      if (opt.kind === 'window') { c.agreedFrom = opt.window_from; c.agreedTo = opt.window_to }
      this.markReady(c, 'berth_confirmed', 'Port Authority', now)
      this.log(c, 'plan', 'system', 'port_control', `Plan confirmed: ${opt.title}.`, 'Port Authority', now)
      this.addAlert(c.port, c, 'plan_confirmed', 'info', `Plan confirmed: ${c.spec.vessel}`, `${opt.title}. Berth ${opt.berth} from ${hhmm(opt.start!)}.`, [...ROLES], null, now)
    } else {
      this.log(c, 'plan', 'system', 'port_control', `Option rejected: ${opt.title}. ${reason}`, 'Port Authority', now)
    }
    this.decisions.push({ callId: id, option_key: opt.key, title: opt.title, option: opt, accepted: accept, reason, at: now })
    return this.detail(c)
  }

  // ---------- manual entry: the base product for ports without systems ----------
  addCall(p: Port, role: Role, b: Record<string, unknown>) {
    if (role === 'terminal_operator') throw new DemoError(403, 'Only the Port Authority, Marine Department or a shipping agent can add a port call.')
    const vessel = text(b.vessel_name, 'Vessel name', 80)
    const imoRaw = text(b.imo, 'IMO number', 7, false)
    if (imoRaw && !/^\d{7}$/.test(imoRaw)) throw new DemoError(422, 'The IMO number has 7 digits.')
    const cargo = text(b.cargo_type, 'Cargo type', 20)
    if (!CARGO.includes(cargo)) throw new DemoError(422, `Cargo type must be one of ${CARGO.join(', ')}.`)
    const channel = (b.channel as Channel) ?? 'phone'
    if (!CHANNELS.includes(channel)) throw new DemoError(422, 'Unknown channel.')
    const now = this.now(), eta = time(b.reported_eta, 'Reported ETA')
    if (eta < now - 24 * H || eta > now + 14 * 24 * H) throw new DemoError(422, 'The ETA must be within the last day or the next 14 days.')
    const agent = role === 'shipping_agent' ? DEMO_AGENT : text(b.agent, 'Agent', 80)
    const ref = text(b.reference, 'Reference', 30, false) || `${p.spec.refPrefix}-${String(++p.seq).padStart(4, '0')}`
    if (this.calls.some((c) => c.port === p.spec.code && c.ref.toLowerCase() === ref.toLowerCase())) throw new DemoError(409, `There is already a call with reference ${ref}.`)
    const spec: CallSpec = {
      port: p.spec.code, ref, source: channel === 'email' ? 'email' : 'manual', vessel, mmsi: null, imo: imoRaw || null,
      shipType: text(b.ship_type, 'Ship type', 60), loa: num(b.loa_m, 'Length', 20, 450), draught: num(b.draught_m, 'Draught', 1, 25),
      agent, cargo, declared: Math.round(this.minuteOf(eta)), ops: Math.round(num(b.ops_hours, 'Time alongside', 1, 96) * 60),
    }
    const c: Call = {
      id: this.calls.length + 1, spec, port: p.spec.code, ref, source: spec.source, token: tokenFor(`${p.spec.code}-${ref}`), status: 'expected', reported: eta,
      plannedBerth: null, plannedStart: null, release: null, releaseSource: null, actualArrival: null, agreedFrom: null, agreedTo: null,
      ready: new Map(), updates: [],
    }
    this.calls.push(c)
    const by = ROLE_LABEL[role]
    this.markReady(c, 'arrival_notice', by, now)
    const note = text(b.note, 'Note', 500, false)
    this.log(c, 'created', channel, role === 'shipping_agent' ? 'agent' : 'port_control', `Arrival notice by ${CHANNEL_LABEL[channel]}: ETA ${hhmm(eta)}.${note ? ` ${note}` : ''}`, by, now)
    this.addAlert(p.spec.code, c, 'new_call', 'info', `New port call: ${vessel}`, `${spec.shipType}, ETA ${hhmm(eta)}, agent ${agent}. Added by ${by}.`,
      ['port_authority', 'marine', 'terminal_operator'], null, now)
    return this.detail(c)
  }

  logUpdate(c: Call, role: Role, b: Record<string, unknown>) {
    const kind = String(b.kind ?? '')
    if (!KINDS_BY_ROLE[role].includes(kind)) throw new DemoError(403, `A ${ROLE_LABEL[role]} user cannot report this kind of update.`)
    const channel = b.channel as Channel, party = b.party as Party
    if (!CHANNELS.includes(channel)) throw new DemoError(422, 'Choose how the update came in.')
    if (!PARTIES.includes(party)) throw new DemoError(422, 'Choose who gave the update.')
    const note = text(b.note, 'Note', 500, kind === 'note')
    const now = this.now(), by = ROLE_LABEL[role], who = `${PARTY_LABEL[party]} by ${CHANNEL_LABEL[channel]}`
    const tail = note ? ` ${note}` : ''
    let line: string, severity: Alert['severity'] = 'info'
    let audience: string[] = [...ROLES]
    if (kind === 'eta') {
      if (c.status !== 'expected') throw new DemoError(409, 'The vessel has already arrived.')
      const t = time(b.time, 'New ETA')
      if (t < now - 6 * H || t > now + 14 * 24 * H) throw new DemoError(422, 'The ETA must be within the last 6 hours or the next 14 days.')
      const was = c.reported
      c.reported = t
      line = `${who}: new ETA ${hhmm(t)} (was ${hhmm(was)}).${tail}`
      if (Math.abs(t - was) >= H) severity = 'warning'
      audience = ['port_authority', 'shipping_agent', 'marine', 'terminal_operator']
    } else if (kind === 'arrived') {
      if (c.status !== 'expected') throw new DemoError(409, 'The vessel is already recorded as arrived.')
      const t = b.time ? time(b.time, 'Arrival time') : now
      if (t > now + 10 * MIN) throw new DemoError(422, 'The arrival time cannot be in the future.')
      this.arrive(c, t, now, [channel, party, `${who}: at the pilot boarding point at ${hhmm(t)}.${tail}`])
      this.markReady(c, 'arrival_recorded', by, now)
      return this.detail(c)
    } else if (kind === 'finish') {
      if (!c.plannedBerth || c.plannedStart == null) throw new DemoError(409, 'Plan a berth for this call first.')
      const t = time(b.time, 'Finish time')
      if (t < c.plannedStart) throw new DemoError(422, 'Cargo work cannot finish before the ship is alongside.')
      c.release = [t, t]; c.releaseSource = 'reported'
      line = `${who}: cargo work to finish at ${hhmm(t)}, berth free then.${tail}`
      audience = ['port_authority', 'terminal_operator', 'marine']
    } else if (kind === 'departed') {
      if (c.status !== 'alongside' && c.status !== 'arrived') throw new DemoError(409, 'Only a ship that has arrived can depart.')
      const t = b.time ? time(b.time, 'Departure time') : now
      c.status = 'departed'
      if (c.plannedStart != null) c.release = [t, t]
      line = `${who}: left ${c.plannedBerth ? `Berth ${c.plannedBerth}` : 'the port'} at ${hhmm(t)}.${tail}`
    } else {
      line = `${who}: ${note}`
      audience = ['port_authority', 'marine']
    }
    this.log(c, kind, channel, party, line, by, now)
    this.addAlert(c.port, c, 'update', severity, `Update: ${c.spec.vessel}`, line, audience, null, now)
    // A departed call leaves the active views, so there is no detail to return.
    return c.status === 'departed' ? { id: c.id, departed: true } : this.detail(c)
  }

  markReady(c: Call, key: string, by: string, at: number) {
    if (this.ports.get(c.port)!.readiness.some((i) => i.key === key) && !c.ready.has(key)) c.ready.set(key, { at, by })
  }

  setReady(c: Call, key: string, done: boolean, role: Role) {
    const item = this.ports.get(c.port)!.readiness.find((i) => i.key === key)
    if (!item) throw new DemoError(404, 'No such checklist item at this port.')
    if (role !== 'port_authority' && role !== item.owner) {
      throw new DemoError(403, item.owner === 'port_authority' ? `Only the Port Authority can change “${item.label}”.` : `Only the ${ROLE_LABEL[item.owner]} or the Port Authority can change “${item.label}”.`)
    }
    const now = this.now()
    if (done) c.ready.set(key, { at: now, by: ROLE_LABEL[role] })
    else c.ready.delete(key)
    this.log(c, 'readiness', 'system', role === 'shipping_agent' ? 'agent' : role === 'terminal_operator' ? 'terminal' : 'port_control',
      `${done ? 'Done' : 'Reopened'}: ${item.label}.`, ROLE_LABEL[role], now)
    return this.detail(c)
  }

  setReadinessItems(p: Port, items: unknown) {
    if (!Array.isArray(items) || items.length < 1 || items.length > 12) throw new DemoError(422, 'Keep between 1 and 12 checklist items.')
    const seen = new Set<string>()
    const next: ReadinessSpec[] = items.map((raw: Record<string, unknown>) => {
      const label = text(raw.label, 'Item name', 80)
      const owner = raw.owner as Role
      if (!ROLES.includes(owner)) throw new DemoError(422, `Choose who is responsible for “${label}”.`)
      let key = typeof raw.key === 'string' && raw.key ? raw.key : slug(label)
      while (seen.has(key)) key = `${key}_2`
      seen.add(key)
      const msw = text(raw.msw_term, 'Single Window term', 20, false)
      return { key, label, owner, msw_term: msw || null }
    })
    p.readiness = next
    return this.portOut(p)
  }

  /** Put a call on a berth by hand: checks the berth fits, then plans it. Returns a problem, or null. */
  assign(c: Call, berthCode: string, start: number, by: string): string | null {
    const p = this.ports.get(c.port)!
    const b = p.spec.berths.find((x) => x.code.toLowerCase() === berthCode.trim().toLowerCase())
    if (!b) return `No berth ${berthCode} at ${p.spec.name}.`
    if (c.status === 'alongside' || c.status === 'departed') return `${c.spec.vessel} is already ${c.status}.`
    if (c.spec.loa > b.loa) return `${short(c.spec.vessel)} is ${c.spec.loa} m long; Berth ${b.code} takes up to ${b.loa} m.`
    if (c.spec.draught > b.draught) return `${short(c.spec.vessel)} draws ${c.spec.draught} m; Berth ${b.code} has ${b.draught} m.`
    if (!b.cargo.includes(c.spec.cargo)) return `Berth ${b.code} does not handle ${c.spec.cargo} cargo.`
    const now = this.now()
    if (start < now - 2 * H || start > now + 14 * 24 * H) return 'The start must be within the next 14 days.'
    c.plannedBerth = b.code; c.plannedStart = start
    this.markReady(c, 'berth_confirmed', by, now)
    this.log(c, 'plan', 'system', 'port_control', `Planned at Berth ${b.code} from ${hhmm(start)}.`, by, now)
    this.addAlert(c.port, c, 'plan_confirmed', 'info', `Berth planned: ${c.spec.vessel}`, `Berth ${b.code} from ${hhmm(start)}.`, [...ROLES], null, now)
    return null
  }

  importPlan(p: Port, rows: unknown) {
    if (!Array.isArray(rows) || rows.length === 0) throw new DemoError(422, 'The file has no rows.')
    if (rows.length > 200) throw new DemoError(422, 'Import at most 200 rows at a time.')
    let applied = 0
    const problems: { row: number; call: string; message: string }[] = []
    rows.forEach((raw: Record<string, unknown>, i) => {
      const key = String(raw.call ?? '').trim(), k = key.toLowerCase()
      const active = this.calls.filter((c) => c.port === p.spec.code && c.status !== 'departed')
      const c = active.find((x) => x.ref.toLowerCase() === k) ?? active.find((x) => x.spec.vessel.toLowerCase() === k || short(x.spec.vessel).toLowerCase() === k)
      if (!c) { problems.push({ row: i + 1, call: key, message: 'No active call with this reference or vessel name.' }); return }
      const start = typeof raw.start === 'string' ? Date.parse(raw.start) : NaN
      if (Number.isNaN(start)) { problems.push({ row: i + 1, call: key, message: 'The start time is not a date and time.' }); return }
      const problem = this.assign(c, String(raw.berth ?? ''), start, 'Port Authority (import)')
      if (problem) problems.push({ row: i + 1, call: key, message: problem })
      else applied++
    })
    return { applied, problems }
  }

  addContact(p: Port, b: Record<string, unknown>) {
    const role = b.role as Role
    if (!ROLES.includes(role)) throw new DemoError(422, 'Choose the role this contact plays.')
    const channel = b.channel as Contact['channel']
    if (!['email', 'sms', 'whatsapp'].includes(channel)) throw new DemoError(422, 'Choose email, SMS or WhatsApp.')
    const address = text(b.address, channel === 'email' ? 'Email address' : 'Phone number', 120)
    if (channel === 'email' ? !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(address) : !/^\+?[\d\s-]{7,20}$/.test(address)) {
      throw new DemoError(422, channel === 'email' ? 'Enter a valid email address.' : 'Enter a phone number with country code.')
    }
    const ct: Contact = { id: this.next.contact++, port: p.spec.code, name: text(b.name, 'Name', 80), organisation: text(b.organisation, 'Organisation', 120), role, channel, address }
    this.contacts.push(ct)
    return withoutPort(ct)
  }

  shared(token: string) {
    const c = this.calls.find((x) => x.token === token && x.status !== 'departed')
    if (!c) throw new DemoError(404, 'This link has expired or the ship has left.')
    const p = this.ports.get(c.port)!, v = this.view(c.port).find((x) => x.call.id === c.id)!
    const iso = (ms: number | null) => (ms == null ? null : new Date(ms).toISOString())
    return {
      reference: c.ref, reference_label: this.has(p, 'msw') ? 'SCN' : 'Reference', vessel: c.spec.vessel, ship_type: c.spec.shipType, port: p.spec.name,
      status: c.status, reported_eta: iso(c.reported), predicted_eta: iso(v.eta), eta_source: v.source,
      berth: v.berth, berth_start: v.berth ? iso(c.status === 'alongside' ? c.plannedStart : v.ready ?? c.plannedStart) : null, wait_min: v.wait, as_of: iso(this.now()),
    }
  }

  schedule(p: Port, sees: (c: Call) => boolean) {
    if (!this.planning(p)) throw new DemoError(409, 'No berths are registered at this port yet.')
    const iso = (ms: number | null) => (ms == null ? null : new Date(ms).toISOString())
    const rows = new Map(p.spec.berths.map((b) => [b.code, { code: b.code, max_loa_m: b.loa, max_draught_m: b.draught, cargo_types: b.cargo, bars: [] as unknown[] }]))
    rows.set('unassigned', { code: 'unassigned', max_loa_m: 0, max_draught_m: 0, cargo_types: [], bars: [] })
    for (const v of this.view(p.spec.code)) {
      const c = v.call, label = sees(c) ? short(c.spec.vessel) : 'Occupied', ops = c.spec.ops * MIN
      if (v.berth && c.plannedStart != null) {
        const start = c.status === 'alongside' ? c.plannedStart : Math.max(c.plannedStart, v.ready ?? c.plannedStart)
        const end = c.release ? c.release[1] : start + ops
        const kind = c.status === 'alongside' ? 'alongside' : v.dec?.accepted ? 'confirmed' : 'planned'
        rows.get(v.berth)!.bars.push({ call_id: c.id, label, start: iso(start), end: iso(end), kind, planned_start: iso(c.plannedStart),
          release_from: iso(c.release?.[0] ?? null), release_to: iso(c.release?.[1] ?? null), conflict_until: iso(v.until) })
      } else if (c.status === 'expected' || c.status === 'arrived') {
        const start = Math.max(v.eta + PILOTAGE, c.status === 'arrived' ? this.now() : 0)
        rows.get('unassigned')!.bars.push({ call_id: c.id, label, start: iso(start), end: iso(start + ops), kind: 'predicted', planned_start: null, release_from: null, release_to: null, conflict_until: null })
      }
    }
    const out = [...rows.values()].map((r) => (r.code === 'unassigned' ? { ...r, max_loa_m: null, max_draught_m: null } : r))
    return { now: iso(this.now()), plan_source: this.has(p, 'pms') ? 'pms' : 'manual', rows: out }
  }

  positions(p: Port, sees: (c: Call) => boolean) {
    const now = this.now(), feats: unknown[] = [], spec = p.spec, ais = this.has(p, 'ais')
    const berthXY = new Map(spec.berths.map((b) => [b.code, [b.lon, b.lat]]))
    for (const v of this.view(spec.code, now)) {
      const c = v.call
      if (!sees(c)) continue
      let xy: number[] | undefined, sog: number | null = 0, cog: number | null = null
      if (c.status === 'alongside' && v.berth) xy = berthXY.get(v.berth)
      else if (c.status === 'alongside' || c.status === 'arrived') xy = [spec.anchorage[1], spec.anchorage[0]]
      else if (ais && c.spec.track && c.spec.arrive != null) {
        const m = this.minuteOf(now)
        if (m < firstMinute(c.spec)) continue
        const [lat, lon] = destination(spec.pilot[0], spec.pilot[1], c.spec.track.bearing, distanceToGo(c.spec, m))
        xy = [lon, lat]; sog = speedAt(c.spec, m); cog = (c.spec.track.bearing + 180) % 360
      }
      if (!xy) continue
      feats.push({ type: 'Feature', geometry: { type: 'Point', coordinates: xy }, properties: { call_id: c.id, name: c.spec.vessel, risk: v.risk, status: c.status, sog, cog } })
    }
    return { type: 'FeatureCollection', features: feats,
      port: { pilot: [spec.pilot[1], spec.pilot[0]], anchorage: [spec.anchorage[1], spec.anchorage[0]], berths: spec.berths.map((b) => ({ code: b.code, coordinates: [b.lon, b.lat] })) } }
  }

  alertsFor(port: string, role: string, sees: (c: Call) => boolean) {
    return this.alerts.filter((a) => a.port === port && a.audience.includes(role))
      .filter((a) => { const c = a.call_id ? this.calls.find((x) => x.id === a.call_id) : null; return !c || sees(c) })
      .sort((a, b) => b.created_at - a.created_at || b.id - a.id)
      .map((a) => ({ id: a.id, call_id: a.call_id, kind: a.kind, severity: a.severity, title: a.title, body: a.body, created_at: new Date(a.created_at).toISOString(), acknowledged: a.acks.has(role) }))
  }

  /** Re-run the plan with the changes applied and compare it with the live plan. */
  whatif(p: Port, changes: WhatIfChange[], sees: (c: Call) => boolean) {
    const code = p.spec.code, now = this.now(), iso = (ms: number | null) => (ms == null ? null : new Date(ms).toISOString())
    if (changes.length > 10) throw new DemoError(422, 'Use at most 10 changes in one scenario.')
    const sim: Sim = { etaShift: new Map(), releaseShift: new Map(), extraWins: [] }
    const labels: string[] = []
    const callIn = (id?: number) => {
      const c = this.calls.find((x) => x.id === id && x.port === code && x.status !== 'departed')
      if (!c || !sees(c)) throw new DemoError(404, 'That vessel is not an active call at this port.')
      return c
    }
    const signed = (m: number) => `${m >= 0 ? '+' : '−'}${Math.floor(Math.abs(m) / 60) ? `${Math.floor(Math.abs(m) / 60)} h ` : ''}${Math.abs(m) % 60 ? `${Math.abs(m) % 60} m` : ''}`.trim()
    for (const ch of changes) {
      const mins = Math.round(Number(ch.minutes ?? 0))
      if (ch.type === 'delay') {
        const c = callIn(ch.call_id)
        if (c.status !== 'expected') throw new DemoError(422, `${c.spec.vessel} has already arrived, so its arrival cannot be moved.`)
        if (Math.abs(mins) > 24 * 60) throw new DemoError(422, 'Move an arrival by at most 24 hours.')
        sim.etaShift.set(c.id, (sim.etaShift.get(c.id) ?? 0) + mins * MIN)
        labels.push(`${short(c.spec.vessel)} arrives ${signed(mins)}`)
      } else if (ch.type === 'release') {
        const c = callIn(ch.call_id)
        if (!c.plannedBerth || c.plannedStart == null) throw new DemoError(422, `${c.spec.vessel} has no berth slot to move.`)
        if (Math.abs(mins) > 24 * 60) throw new DemoError(422, 'Move a release by at most 24 hours.')
        sim.releaseShift.set(c.id, (sim.releaseShift.get(c.id) ?? 0) + mins * MIN)
        labels.push(`${short(c.spec.vessel)} leaves Berth ${c.plannedBerth} ${signed(mins)}`)
      } else if (ch.type === 'close_berth') {
        if (!this.planning(p)) throw new DemoError(409, 'Closing a berth needs a berth plan at this port.')
        const berth = p.spec.berths.find((x) => x.code === ch.berth)
        if (!berth) throw new DemoError(422, `No berth ${ch.berth} at this port.`)
        const hours = Number(ch.hours ?? 0), startIn = Math.max(0, Number(ch.start_in_minutes ?? 0))
        if (!(hours > 0 && hours <= 48)) throw new DemoError(422, 'Close a berth for between 1 and 48 hours.')
        const start = now + startIn * MIN
        sim.extraWins.push({ callId: -1 - sim.extraWins.length, berth: berth.code, start, end: start + hours * H })
        labels.push(`Berth ${berth.code} closed ${hhmm(start)}–${hhmm(start + hours * H)}`)
      } else throw new DemoError(422, `Unknown change ${String(ch.type)}.`)
    }
    const before = this.view(code, now).filter((v) => sees(v.call))
    const after = this.view(code, now, sim).filter((v) => sees(v.call))
    const totals = (vs: typeof before) => ({ waiting_minutes: vs.reduce((a, v) => a + v.wait, 0), conflicts: vs.filter((v) => v.conflict).length, high_risk: vs.filter((v) => v.risk === 'high').length })
    const bars = (vs: typeof before, s?: Sim) => vs.filter((v) => v.berth && v.call.plannedStart != null).map((v) => {
      const c = v.call, start = c.status === 'alongside' ? c.plannedStart! : Math.max(c.plannedStart!, v.ready ?? c.plannedStart!)
      const end = (c.release ? c.release[1] : start + c.spec.ops * MIN) + (s?.releaseShift.get(c.id) ?? 0)
      return { call_id: c.id, label: short(c.spec.vessel), berth: v.berth, start: iso(start), end: iso(end), conflict: v.conflict }
    })
    const rows = after.map((a) => {
      const b0 = before.find((x) => x.call.id === a.call.id)!
      const topBefore = b0.options.find((o) => o.recommended), top = a.options.find((o) => o.recommended)
      const changed = b0.wait !== a.wait || b0.conflict !== a.conflict || b0.risk !== a.risk || b0.eta !== a.eta || b0.ready !== a.ready
        || (topBefore?.title ?? '') !== (top?.title ?? '')
      return {
        id: a.call.id, vessel: a.call.spec.vessel, status: a.call.status, berth: a.berth,
        eta_before: iso(b0.eta), eta_after: iso(a.eta), ready_before: iso(b0.ready), ready_after: iso(a.ready),
        wait_before: b0.wait, wait_after: a.wait, conflict_before: b0.conflict, conflict_after: a.conflict,
        risk_before: b0.risk, risk_after: a.risk, changed,
        recommendation_before: topBefore ? { title: topBefore.title, wait_min: topBefore.wait_min } : null,
        recommendation: top ? { title: top.title, wait_min: top.wait_min } : null,
      }
    }).sort((x, y) => Number(y.changed) - Number(x.changed) || (y.wait_after - y.wait_before) - (x.wait_after - x.wait_before))
    return {
      now: iso(now), labels, baseline: totals(before), scenario: totals(after), calls: rows,
      timeline: { berths: p.spec.berths.map((x) => x.code), before: bars(before), after: bars(after, sim),
        closures: sim.extraWins.map((w) => ({ berth: w.berth, start: iso(w.start), end: iso(w.end) })) },
    }
  }

  /** Backtest of the kinematic ETA on every demo track: mean absolute error by hours before arrival. */
  accuracy() {
    const hoursBefore = [12, 9, 6, 4, 3, 2, 1]
    return hoursBefore.map((h) => {
      const errs: number[] = []
      for (const c of this.calls) {
        if (!c.spec.track || c.spec.arrive == null) continue
        const t = this.at(c.spec.arrive - h * 60)
        if (this.minuteOf(t) < firstMinute(c.spec) + 30) continue
        const r = this.predictAt(c, t)
        if (r) errs.push(Math.abs(r.eta - this.at(c.spec.arrive)) / MIN)
      }
      errs.sort((a, b) => a - b)
      const mean = errs.length ? errs.reduce((a, b) => a + b, 0) / errs.length : 0
      return { hours_before: h, mean_abs_error_min: Math.round(mean), p90_error_min: Math.round(errs[Math.floor(errs.length * 0.9)] ?? 0), samples: errs.length }
    }).filter((r) => r.samples >= 5)
  }
}

let engine: Engine | null = null
const DAY_END_MINUTE = 1500 // 01:00 the next day: every sample call has left by then

export function demoEngine() {
  if (!engine || engine.now() > engine.at(DAY_END_MINUTE)) engine = new Engine()
  return engine
}
export function restartDemo() {
  engine = new Engine()
}
