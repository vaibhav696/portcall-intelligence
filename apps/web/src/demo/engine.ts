/**
 * In-browser demo engine.
 *
 * Answers the same routes as the Python API (services/portcall) so the web app can
 * run on a static host such as GitHub Pages. The rules are a direct port of
 * portcall/domain (ETA, berth slots, risk, options) and portcall/service.py
 * (call status, alerts, decisions). Vessel positions come from the same
 * scenario tracks the Python sample feed is generated from.
 */
import { CALLS, DAY_START_MINUTE, PORTS, TZ_OFFSET_MIN, type CallSpec, type PortSpec } from './scenario'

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
const DEMO_AGENT = 'Sample Agency'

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

// ---------- state ----------
interface Call {
  id: number; spec: CallSpec; port: string; status: 'expected' | 'arrived' | 'alongside' | 'departed'
  declared: number; plannedBerth: string | null; plannedStart: number | null; release: [number, number] | null
  actualArrival: number | null; agreedFrom: number | null; agreedTo: number | null
  pan: string; ac: string
}
interface Port { spec: PortSpec; integrations: Record<string, boolean>; threshold: number }
interface Decision { callId: number; option_key: string; title: string; option: Opt; accepted: boolean; reason: string | null; at: number }
interface Alert { id: number; port: string; call_id: number | null; kind: string; severity: 'critical' | 'warning' | 'info'; title: string; body: string; audience: string[]; created_at: number; dedupe: string | null; acks: Set<string> }

class Engine {
  realAnchor = Date.now()
  dayStart: number
  scenarioAnchor: number
  ports = new Map<string, Port>()
  calls: Call[] = []
  decisions: Decision[] = []
  alerts: Alert[] = []
  nextAlert = 1

  constructor() {
    const local = Date.now() + TZ_OFFSET_MIN * MIN
    this.dayStart = Math.floor(local / (24 * H)) * 24 * H - TZ_OFFSET_MIN * MIN
    this.scenarioAnchor = this.at(DAY_START_MINUTE)
    for (const p of PORTS) {
      const integrations: Record<string, boolean> = {}
      for (const s of ['msw', 'ais', 'weather', 'pms', 'tos', 'marine']) integrations[s] = p.systems.includes(s)
      this.ports.set(p.code, { spec: p, integrations, threshold: 120 })
    }
    this.calls = CALLS.map((c, i) => ({
      id: i + 1, spec: c, port: c.port, status: c.status ?? 'expected', declared: this.at(c.declared),
      plannedBerth: c.berth ?? null, plannedStart: c.berthStart != null ? this.at(c.berthStart) : null,
      release: c.release ? [this.at(c.release[0]), this.at(c.release[1])] : null,
      actualArrival: c.status === 'alongside' ? this.at(c.declared) : null, agreedFrom: null, agreedTo: null,
      pan: c.pan ?? 'approved', ac: c.ac ?? 'not_filed',
    }))
  }

  at(minute: number) { return this.dayStart + minute * MIN }
  minuteOf(ms: number) { return (ms - this.dayStart) / MIN }
  now() { return this.scenarioAnchor + (Date.now() - this.realAnchor) * SPEED }
  has(p: Port, s: string) { return !!p.integrations[s] }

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
    const pms = this.has(port, 'pms')
    const windows = pms ? [...this.windows(calls, sim), ...(sim?.extraWins ?? [])] : []
    return calls.map((c) => {
      let eta = c.declared, conf: number | null = null, dist: number | null = null
      if ((c.status === 'arrived' || c.status === 'alongside') && c.actualArrival != null) { eta = c.actualArrival; conf = 0; dist = 0 }
      else { const p = this.predictAt(c, now); if (p) { eta = p.eta; conf = p.confidence; dist = p.distance } }
      if (c.status === 'expected' && sim?.etaShift.has(c.id)) eta += sim.etaShift.get(c.id)!
      const delta = c.status === 'expected' ? minutes(eta - c.declared) : 0
      const berth = pms && c.plannedBerth ? c.plannedBerth : null
      let ready: number | null = null, wait = 0, conflict = false, until: number | null = null
      const ops = c.spec.ops * MIN
      if (pms && (c.status === 'expected' || c.status === 'arrived') && berth) {
        const atBerth = c.status === 'arrived' ? Math.max(eta + PILOTAGE, now) : eta + PILOTAGE
        ready = earliestSlot(windows, berth, atBerth, ops, c.id)
        wait = minutes(ready - atBerth)
        if (c.plannedStart != null) {
          const firstFree = earliestSlot(windows, berth, c.plannedStart, ops, c.id)
          conflict = firstFree > c.plannedStart
          until = conflict ? firstFree : null
        }
      }
      const dec = this.latestDecision(c.id)
      const risk = c.status === 'alongside' ? 'low' : riskLevel(delta, wait, port.threshold)
      const settled = !!dec && dec.accepted && !conflict && wait < 30
      const needs = conflict || wait >= 30 || (Math.abs(delta) >= port.threshold && !berth)
      let options: Opt[] = []
      if (pms && (c.status === 'expected' || c.status === 'arrived') && needs && !settled) {
        options = this.recommend(c, port, c.status === 'expected' ? eta : Math.max(eta, now - PILOTAGE), berth, ops, windows)
      }
      return { call: c, eta, conf, dist, delta, berth, ready, wait, conflict, until, risk: risk as 'high' | 'medium' | 'low', dec, options }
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

  // ---------- worker loop (port of service.refresh) ----------
  addAlert(port: string, call: Call | null, kind: string, severity: Alert['severity'], title: string, body: string, audience: string[], dedupe: string | null, now: number) {
    if (dedupe && this.alerts.some((a) => a.dedupe === dedupe)) return
    this.alerts.push({ id: this.nextAlert++, port, call_id: call?.id ?? null, kind, severity, title, body, audience, created_at: now, dedupe, acks: new Set() })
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
        c.status = 'arrived'; c.actualArrival = this.at(c.spec.arrive)
        this.addAlert(c.port, c, 'arrived', 'info', `Arrived: ${c.spec.vessel}`,
          `Reached the pilot boarding point at ${hhmm(c.actualArrival)} (declared ${hhmm(c.declared)}).`, ['port_authority', 'shipping_agent', 'marine'], `arrived:${c.id}`, now)
      }
    }
    for (const code of this.ports.keys()) {
      const port = this.ports.get(code)!
      const active = this.calls.filter((c) => c.port === code && c.status !== 'departed')
      const windows = this.has(port, 'pms') ? this.windows(active) : []
      for (const v of this.view(code, now)) {
        const c = v.call
        const plannedBefore = c.plannedStart
        if (c.status === 'arrived') {
          const atBerth = c.actualArrival! + PILOTAGE
          const start = v.berth ? earliestSlot(windows, v.berth, atBerth, c.spec.ops * MIN, c.id) : atBerth
          if (now >= start) { c.status = 'alongside'; if (c.plannedBerth) c.plannedStart = start }
        } else if (c.status === 'alongside' && c.plannedStart != null) {
          const end = c.release ? c.release[1] : c.plannedStart + c.spec.ops * MIN
          if (now >= end) c.status = 'departed'
        }
        if (c.status === 'expected' && Math.abs(v.delta) >= port.threshold) {
          this.addAlert(code, c, 'eta_change', 'warning', `ETA changed: ${c.spec.vessel}`,
            `Predicted arrival ${hhmm(v.eta)} against declared ${hhmm(c.declared)}.${c.spec.cause ? ` ${c.spec.cause}.` : ''}`,
            ['port_authority', 'shipping_agent', 'marine'], `eta:${c.id}:${v.delta > 0 ? 'late' : 'early'}`, now)
        }
        if (v.conflict && v.until != null && plannedBefore != null && c.status !== 'alongside') {
          this.addAlert(code, c, 'berth_conflict', 'critical', `Berth conflict: ${c.spec.vessel}`,
            `Berth ${v.berth} is planned from ${hhmm(plannedBefore)} but is predicted free only at ${hhmm(v.until)}. Options are ready.`,
            ['port_authority', 'terminal_operator', 'shipping_agent'], `conflict:${c.id}:${v.berth}:${plannedBefore}`, now)
        }
      }
    }
  }

  // ---------- API ----------
  handle(method: string, path: string, role: string, body: Record<string, unknown> | null): unknown {
    this.refresh()
    const sees = (c: Call) => role !== 'shipping_agent' || c.spec.agent === DEMO_AGENT
    const getPort = (code: string) => { const p = this.ports.get(code); if (!p) throw new DemoError(404, `No port with code ${code}.`); return p }
    const pa = () => { if (role !== 'port_authority') throw new DemoError(403, 'Only a Port Authority user can do this.') }
    const iso = (ms: number | null) => (ms == null ? null : new Date(ms).toISOString())
    let m: RegExpMatchArray | null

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
      if (['msw', 'ais'].includes(m[2])) throw new DemoError(422, 'MSW/PCS and AIS are required and cannot be switched off.')
      if (!(m[2] in p.integrations)) throw new DemoError(404, `Unknown system ${m[2]}.`)
      p.integrations[m[2]] = !!body?.enabled
      return this.portOut(p)
    }
    if ((m = path.match(/^\/ports\/(\w+)\/summary$/))) {
      const p = getPort(m[1]), views = this.view(m[1]).filter((v) => sees(v.call)), pms = this.has(p, 'pms')
      return {
        now: iso(this.now()), calls: views.length,
        material_eta_changes: views.filter((v) => Math.abs(v.delta) >= p.threshold).length,
        conflicts: pms ? views.filter((v) => v.conflict).length : null,
        waiting_minutes: pms ? views.reduce((a, v) => a + v.wait, 0) : null,
        open_alerts: this.alertsFor(m[1], role, sees).filter((a) => !a.acknowledged).length,
      }
    }
    if ((m = path.match(/^\/ports\/(\w+)\/calls$/))) {
      const p = getPort(m[1]), order = { high: 0, medium: 1, low: 2 }
      return this.view(m[1]).filter((v) => sees(v.call))
        .sort((a, b) => Number(a.call.status === 'alongside') - Number(b.call.status === 'alongside') || order[a.risk] - order[b.risk] || a.eta - b.eta)
        .map((v) => this.callOut(v, p))
    }
    if ((m = path.match(/^\/calls\/(\d+)$/))) {
      const c = this.calls.find((x) => x.id === Number(m![1]))
      if (!c || !sees(c)) throw new DemoError(404, 'Port call not found.')
      if (c.status === 'departed') throw new DemoError(404, 'This call has departed.')
      return this.detail(c)
    }
    if ((m = path.match(/^\/calls\/(\d+)\/decisions$/)) && method === 'POST') {
      pa()
      return this.decide(Number(m[1]), String(body?.option_key ?? ''), !!body?.accept, (body?.reason as string) ?? null)
    }
    if ((m = path.match(/^\/ports\/(\w+)\/schedule$/))) return this.schedule(getPort(m[1]), sees)
    if ((m = path.match(/^\/ports\/(\w+)\/positions$/))) return this.positions(getPort(m[1]), sees)
    if ((m = path.match(/^\/ports\/(\w+)\/alerts$/))) { getPort(m[1]); return this.alertsFor(m[1], role, sees) }
    if ((m = path.match(/^\/alerts\/(\d+)\/ack$/)) && method === 'POST') {
      const a = this.alerts.find((x) => x.id === Number(m![1]))
      if (!a) throw new DemoError(404, 'Alert not found.')
      a.acks.add(role)
      return undefined
    }
    if (path === '/insights/accuracy') return this.accuracy()
    if ((m = path.match(/^\/ports\/(\w+)\/whatif$/)) && method === 'POST') return this.whatif(getPort(m[1]), (body?.changes as WhatIfChange[]) ?? [], sees)
    throw new DemoError(404, `No route ${method} ${path} in the demo.`)
  }

  portOut(p: Port) {
    const has = (s: string) => this.has(p, s)
    return {
      code: p.spec.code, name: p.spec.name, timezone: 'Asia/Muscat', eta_threshold_minutes: p.threshold,
      integrations: Object.entries(p.integrations).sort().map(([system, enabled]) => ({ system, enabled })),
      features: { predicted_eta: has('ais'), berth_planner: has('pms'), berth_conflicts: has('pms'), release_forecast: has('pms') && has('tos'), nautical_checks: has('marine'), congestion: has('pms') },
    }
  }

  reason(v: ReturnType<Engine['view']>[number], thr: number) {
    const c = v.call
    if (c.status === 'alongside') return v.berth ? `Alongside Berth ${v.berth}` : 'Alongside'
    if (c.status === 'arrived') return v.berth && v.wait ? `Waiting for Berth ${v.berth}, ready ${hhmm(v.ready!)}` : 'Arrived at the pilot station'
    if (v.conflict) return `Berth ${v.berth} busy until ${hhmm(v.until!)}, expected wait ${Math.floor(v.wait / 60)} h ${v.wait % 60} m`
    if (Math.abs(v.delta) >= thr) return `ETA ${v.delta > 0 ? '+' : '-'}${Math.floor(Math.abs(v.delta) / 60)} h ${Math.abs(v.delta) % 60} m against declared`
    if (v.wait) return `Expected wait ${v.wait} m at Berth ${v.berth}`
    if (v.dec?.accepted) return `Plan confirmed: ${v.dec.title}`
    return 'On plan'
  }

  callOut(v: ReturnType<Engine['view']>[number], p: Port) {
    const c = v.call, s = c.spec, d = v.dec, iso = (ms: number | null) => (ms == null ? null : new Date(ms).toISOString())
    return {
      id: c.id, scn: s.scn, vessel: s.vessel, imo: s.imo, mmsi: s.mmsi, ship_type: s.shipType, agent: s.agent, cargo_type: s.cargo,
      status: c.status, declared_eta: iso(c.declared), predicted_eta: iso(v.eta), confidence_min: v.conf, distance_nm: v.dist, delta_min: v.delta,
      berth: v.berth, planned_berth_start: v.berth ? iso(c.plannedStart) : null, berth_ready: iso(v.ready), wait_min: v.wait,
      conflict: v.conflict, conflict_until: iso(v.until), risk: v.risk, reason: this.reason(v, p.threshold),
      clearance: { scn: 'approved', pan: c.pan, ac: c.ac, dc: 'not_filed' }, has_options: v.options.length > 0,
      decision: d ? { option_key: d.option_key, title: d.title, accepted: d.accepted, reason: d.reason, decided_by: 'Port Authority', decided_at: iso(d.at) } : null,
    }
  }

  detail(c: Call) {
    const p = this.ports.get(c.port)!, now = this.now()
    const v = this.view(c.port, now).find((x) => x.call.id === c.id)!
    const iso = (ms: number | null) => (ms == null ? null : new Date(ms).toISOString())
    const hist: { predicted_at: string; eta: string; confidence_min: number }[] = []
    if (c.spec.track && c.spec.arrive != null) {
      const end = Math.min(now, this.at(c.spec.arrive) - MIN), start = Math.max(now - 12 * H, this.at(firstMinute(c.spec)) + 6 * MIN)
      for (let t = start; t <= end; t += 15 * MIN) {
        const r = this.predictAt(c, t)
        if (r) hist.push({ predicted_at: iso(t)!, eta: iso(r.eta)!, confidence_min: r.confidence })
      }
    }
    const tl: { label: string; detail: string; state: 'done' | 'pending' | 'blocked' | 'future' }[] = [{ label: 'SCN approved', detail: 'Port Authority', state: 'done' }]
    tl.push(c.pan === 'approved' ? { label: 'PAN approved', detail: 'Port Authority, then Customs', state: 'done' }
      : { label: 'PAN with Customs', detail: 'Approved by the Port Authority, waiting for Customs', state: 'pending' })
    const arrived = c.status !== 'expected'
    tl.push({ label: 'Pilot boarding point', detail: `${arrived ? 'Actual' : 'Predicted'} ${hhmm(v.eta)}${!arrived && v.conf ? ` ±${v.conf} m` : ''} · AIS`, state: arrived ? 'done' : 'future' })
    if (v.berth && c.plannedStart != null) {
      tl.push(v.conflict ? { label: `Berthing planned ${hhmm(c.plannedStart)}`, detail: `Berth ${v.berth} busy until ${hhmm(v.until!)} · PMS`, state: 'blocked' }
        : { label: `Berthing ${hhmm(Math.max(c.plannedStart, v.ready ?? c.plannedStart))}`, detail: `Berth ${v.berth} · PMS`, state: c.status === 'alongside' ? 'done' : 'future' })
    }
    if (this.has(p, 'tos') && c.release) tl.push({ label: 'Berth release', detail: `Predicted ${hhmm(c.release[0])} to ${hhmm(c.release[1])} · TOS`, state: 'pending' })
    tl.push({ label: 'Arrival and departure declarations', detail: 'Filed by the agent in MSW/PCS as today', state: c.ac !== 'not_filed' ? 'pending' : 'future' })
    return {
      ...this.callOut(v, p), cause_note: c.spec.cause ?? null, loa_m: c.spec.loa, draught_m: c.spec.draught,
      release_from: this.has(p, 'tos') ? iso(c.release?.[0] ?? null) : null, release_to: this.has(p, 'tos') ? iso(c.release?.[1] ?? null) : null,
      agreed_window_from: iso(c.agreedFrom), agreed_window_to: iso(c.agreedTo), eta_history: hist, timeline: tl,
      options: v.options.map((o) => ({ ...o, start: iso(o.start), window_from: iso(o.window_from), window_to: iso(o.window_to) })),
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
      this.addAlert(c.port, c, 'plan_confirmed', 'info', `Plan confirmed: ${c.spec.vessel}`, `${opt.title}. Berth ${opt.berth} from ${hhmm(opt.start!)}.`, [...ROLES], null, now)
    }
    this.decisions.push({ callId: id, option_key: opt.key, title: opt.title, option: opt, accepted: accept, reason, at: now })
    return this.detail(c)
  }

  schedule(p: Port, sees: (c: Call) => boolean) {
    if (!this.has(p, 'pms')) throw new DemoError(409, 'The berth planner needs PMS data, which is not connected at this port.')
    const iso = (ms: number | null) => (ms == null ? null : new Date(ms).toISOString())
    const tos = this.has(p, 'tos')
    const rows = new Map(p.spec.berths.map((b) => [b.code, { code: b.code, max_loa_m: b.loa, max_draught_m: b.draught, cargo_types: b.cargo, bars: [] as unknown[] }]))
    rows.set('unassigned', { code: 'unassigned', max_loa_m: 0, max_draught_m: 0, cargo_types: [], bars: [] })
    for (const v of this.view(p.spec.code)) {
      const c = v.call, label = sees(c) ? c.spec.vessel.replace('MV ', '') : 'Occupied', ops = c.spec.ops * MIN
      if (v.berth && c.plannedStart != null) {
        const start = c.status === 'alongside' ? c.plannedStart : Math.max(c.plannedStart, v.ready ?? c.plannedStart)
        const end = c.release ? c.release[1] : start + ops
        const kind = c.status === 'alongside' ? 'alongside' : v.dec?.accepted ? 'confirmed' : 'planned'
        rows.get(v.berth)!.bars.push({ call_id: c.id, label, start: iso(start), end: iso(end), kind, planned_start: iso(c.plannedStart),
          release_from: tos ? iso(c.release?.[0] ?? null) : null, release_to: tos ? iso(c.release?.[1] ?? null) : null, conflict_until: iso(v.until) })
      } else if (c.status === 'expected' || c.status === 'arrived') {
        const start = v.eta + PILOTAGE
        rows.get('unassigned')!.bars.push({ call_id: c.id, label, start: iso(start), end: iso(start + ops), kind: 'predicted', planned_start: null, release_from: null, release_to: null, conflict_until: null })
      }
    }
    const out = [...rows.values()].map((r) => (r.code === 'unassigned' ? { ...r, max_loa_m: null, max_draught_m: null } : r))
    return { now: iso(this.now()), rows: out }
  }

  positions(p: Port, sees: (c: Call) => boolean) {
    const now = this.now(), feats: unknown[] = [], spec = p.spec
    const berthXY = new Map(spec.berths.map((b) => [b.code, [b.lon, b.lat]]))
    for (const v of this.view(spec.code, now)) {
      const c = v.call
      if (!sees(c)) continue
      let xy: number[] | undefined, sog: number | null = 0, cog: number | null = null
      if (c.status === 'alongside' && v.berth) xy = berthXY.get(v.berth)
      else if (c.status === 'alongside' || c.status === 'arrived') xy = [spec.anchorage[1], spec.anchorage[0]]
      else if (c.spec.track && c.spec.arrive != null) {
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
        labels.push(`${c.spec.vessel.replace('MV Sample ', '')} arrives ${signed(mins)}`)
      } else if (ch.type === 'release') {
        const c = callIn(ch.call_id)
        if (!c.plannedBerth || c.plannedStart == null) throw new DemoError(422, `${c.spec.vessel} has no berth slot to move.`)
        if (Math.abs(mins) > 24 * 60) throw new DemoError(422, 'Move a release by at most 24 hours.')
        sim.releaseShift.set(c.id, (sim.releaseShift.get(c.id) ?? 0) + mins * MIN)
        labels.push(`${c.spec.vessel.replace('MV Sample ', '')} leaves Berth ${c.plannedBerth} ${signed(mins)}`)
      } else if (ch.type === 'close_berth') {
        if (!this.has(p, 'pms')) throw new DemoError(409, 'Closing a berth needs PMS data at this port.')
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
      return { call_id: c.id, label: c.spec.vessel.replace('MV Sample ', ''), berth: v.berth, start: iso(start), end: iso(end), conflict: v.conflict }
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
