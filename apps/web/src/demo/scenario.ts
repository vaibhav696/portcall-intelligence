// Demo scenario, mirrored from services/portcall/portcall/scenario.py.
// All names, identifiers, coordinates, contacts and times are sample data. Times are
// minutes after local midnight of the scenario day; negative means the day before.
//
// The three ports show three starting points:
//   Duqm     runs on phone calls, VHF and a berth plan typed in at the berthing meeting
//   Sohar    has its own port and terminal systems (PMS, TOS, marine)
//   Salalah  is also connected to a Maritime Single Window, so its screens use MSW terms

export type Channel = 'vhf' | 'phone' | 'email' | 'whatsapp' | 'in_person' | 'system'
export type Party = 'master' | 'agent' | 'terminal' | 'pilot' | 'port_control' | 'system'
export type Source = 'manual' | 'email' | 'pms' | 'msw'
type Role = 'port_authority' | 'shipping_agent' | 'terminal_operator' | 'marine'

export interface PortSpec {
  code: string
  name: string
  refPrefix: string
  pilot: [number, number] // lat, lon
  anchorage: [number, number]
  systems: string[]
  berths: { code: string; loa: number; draught: number; cargo: string[]; lat: number; lon: number }[]
}

export interface LogSpec { at: number; channel: Channel; party: Party; text: string }

export interface CallSpec {
  port: string
  ref: string
  source: Source
  vessel: string
  mmsi: number | null
  imo: string | null
  shipType: string
  loa: number
  draught: number
  agent: string
  cargo: string
  declared: number // ETA first reported by the agent
  ops: number
  arrive?: number
  track?: { bearing: number; legs: [number, number][]; history?: number }
  berth?: string
  berthStart?: number
  status?: 'expected' | 'alongside'
  release?: [number, number]
  pending?: string[] // readiness items not done yet
  cause?: string
  log?: LogSpec[]
}

export interface ReadinessSpec { key: string; label: string; owner: Role; msw_term: string | null }

/** Default readiness checklist. Each port can rename, add or remove items. */
export const READINESS: ReadinessSpec[] = [
  { key: 'arrival_notice', label: 'Arrival notice received', owner: 'shipping_agent', msw_term: 'SCN' },
  { key: 'documents', label: 'Crew, cargo and health documents received', owner: 'shipping_agent', msw_term: 'PAN' },
  { key: 'berth_confirmed', label: 'Berth confirmed', owner: 'port_authority', msw_term: null },
  { key: 'pilot_booked', label: 'Pilot and tugs booked', owner: 'marine', msw_term: null },
  { key: 'arrival_recorded', label: 'Arrival recorded', owner: 'port_authority', msw_term: 'AC' },
  { key: 'departure_cleared', label: 'Cleared to depart', owner: 'port_authority', msw_term: 'DC' },
]

export interface ContactSpec { port: string; name: string; organisation: string; role: Role; channel: 'email' | 'sms' | 'whatsapp'; address: string }

export const CONTACTS: ContactSpec[] = [
  { port: 'OMDQM', name: 'Operations desk', organisation: 'Gulf Marine Agency', role: 'shipping_agent', channel: 'email', address: 'ops@gulfmarine.example' },
  { port: 'OMDQM', name: 'Duty agent', organisation: 'Sample Agency', role: 'shipping_agent', channel: 'whatsapp', address: '+968 9000 0101' },
  { port: 'OMDQM', name: 'Berth supervisor', organisation: 'Duqm Terminal', role: 'terminal_operator', channel: 'sms', address: '+968 9000 0102' },
  { port: 'OMDQM', name: 'Pilot station', organisation: 'Duqm Marine Services', role: 'marine', channel: 'sms', address: '+968 9000 0103' },
  { port: 'OMSOH', name: 'Operations desk', organisation: 'Coastal Agency', role: 'shipping_agent', channel: 'email', address: 'ops@coastal.example' },
  { port: 'OMSOH', name: 'Pilot station', organisation: 'Sohar Marine Services', role: 'marine', channel: 'sms', address: '+968 9000 0201' },
  { port: 'OMSLL', name: 'Operations desk', organisation: 'Sample Agency', role: 'shipping_agent', channel: 'email', address: 'ops@sampleagency.example' },
]

const PLANNED_PORT = ['ais', 'weather']
const SYSTEMS_PORT = ['ais', 'weather', 'pms', 'tos', 'marine']
const SINGLE_WINDOW_PORT = [...SYSTEMS_PORT, 'msw']

export const PORTS: PortSpec[] = [
  {
    code: 'OMSOH', name: 'Port of Sohar', refPrefix: 'SOH', pilot: [24.6, 56.72], anchorage: [24.64, 56.7], systems: SYSTEMS_PORT,
    berths: [
      { code: 'B1', loa: 300, draught: 14, cargo: ['container', 'general'], lat: 24.513, lon: 56.623 },
      { code: 'B2', loa: 280, draught: 13.5, cargo: ['container', 'bulk'], lat: 24.509, lon: 56.629 },
      { code: 'B3', loa: 260, draught: 12.5, cargo: ['container', 'tanker'], lat: 24.505, lon: 56.635 },
      { code: 'B4', loa: 220, draught: 11, cargo: ['general', 'container'], lat: 24.501, lon: 56.641 },
    ],
  },
  {
    code: 'OMDQM', name: 'Port of Duqm', refPrefix: 'DQM', pilot: [19.64, 57.77], anchorage: [19.68, 57.8], systems: PLANNED_PORT,
    berths: [
      { code: 'Q1', loa: 250, draught: 13, cargo: ['tanker', 'bulk'], lat: 19.668, lon: 57.728 },
      { code: 'Q2', loa: 300, draught: 14, cargo: ['general', 'container', 'bulk'], lat: 19.664, lon: 57.733 },
    ],
  },
  {
    code: 'OMSLL', name: 'Port of Salalah', refPrefix: 'SLL', pilot: [16.9, 54.04], anchorage: [16.87, 54.08], systems: SINGLE_WINDOW_PORT,
    berths: [
      { code: 'B1', loa: 400, draught: 16, cargo: ['container'], lat: 16.948, lon: 54.001 },
      { code: 'B2', loa: 400, draught: 16, cargo: ['container'], lat: 16.944, lon: 54.006 },
      { code: 'B3', loa: 400, draught: 16, cargo: ['container'], lat: 16.94, lon: 54.011 },
    ],
  },
]

const A = 'Sample Agency', G = 'Gulf Marine Agency', C = 'Coastal Agency'

export const CALLS: CallSpec[] = [
  // --- Sohar: plan from PMS, cargo finish times from TOS -----------------------
  { port: 'OMSOH', ref: 'SOH-0398', source: 'pms', vessel: 'MV Sample Cobalt', mmsi: 461000107, imo: '9900107', shipType: 'Container ship', loa: 250, draught: 12, agent: C, cargo: 'container',
    declared: -200, ops: 900, berth: 'B1', berthStart: -120, status: 'alongside', release: [720, 840],
    log: [{ at: 300, channel: 'phone', party: 'terminal', text: 'Terminal planner: cargo work on track, berth free between 12:00 and 14:00.' }] },
  { port: 'OMSOH', ref: 'SOH-0399', source: 'pms', vessel: 'MV Sample Delta', mmsi: 461000108, imo: '9900108', shipType: 'General cargo', loa: 160, draught: 8.5, agent: G, cargo: 'general',
    declared: -150, ops: 800, berth: 'B4', berthStart: -60, status: 'alongside', release: [740, 820] },
  { port: 'OMSOH', ref: 'SOH-0412', source: 'email', vessel: 'MV Sample Meridian', mmsi: 461000101, imo: '9900101', shipType: 'Container ship, 2,800 TEU', loa: 222, draught: 11.5, agent: A, cargo: 'container',
    declared: 480, ops: 390, arrive: 470, track: { bearing: 330, legs: [[0, 12.4]] }, berth: 'B1', berthStart: 510,
    log: [{ at: 120, channel: 'email', party: 'agent', text: 'Arrival notice: ETA 08:00 at the pilot station, 2,800 TEU for Berth B1.' }] },
  { port: 'OMSOH', ref: 'SOH-0418', source: 'email', vessel: 'MV Sample Pearl', mmsi: 461000102, imo: '9900102', shipType: 'Bulk carrier', loa: 229, draught: 12.8, agent: G, cargo: 'bulk',
    declared: 1080, ops: 480, arrive: 1350, track: { bearing: 110, legs: [[0, 13.5], [300, 9.8]], history: 1200 }, pending: ['documents', 'pilot_booked'],
    cause: 'Swell on the approach, speed reduced to 9.8 kn',
    log: [{ at: -300, channel: 'email', party: 'agent', text: 'Arrival notice: ETA 18:00. Documents to follow.' }] },
  { port: 'OMSOH', ref: 'SOH-0409', source: 'pms', vessel: 'MV Sample Horizon', mmsi: 461000103, imo: '9900103', shipType: 'General cargo', loa: 180, draught: 9.5, agent: A, cargo: 'general',
    declared: 690, ops: 465, arrive: 735, track: { bearing: 75, legs: [[0, 11]] }, berth: 'B4', berthStart: 720, pending: ['pilot_booked'] },
  { port: 'OMSOH', ref: 'SOH-0401', source: 'pms', vessel: 'MV Sample Aurora', mmsi: 461000104, imo: '9900104', shipType: 'Container ship, 1,900 TEU', loa: 200, draught: 10.5, agent: G, cargo: 'container',
    declared: 390, ops: 420, arrive: 375, track: { bearing: 60, legs: [[0, 13]] }, berth: 'B2', berthStart: 420,
    log: [{ at: 315, channel: 'vhf', party: 'master', text: 'Master on VHF: 15 nm out, expects the pilot station at 06:15.' }] },
  { port: 'OMSOH', ref: 'SOH-0421', source: 'pms', vessel: 'MV Sample Orion', mmsi: 461000105, imo: '9900105', shipType: 'Tanker', loa: 183, draught: 11, agent: C, cargo: 'tanker',
    declared: 900, ops: 390, arrive: 905, track: { bearing: 100, legs: [[0, 12]] }, berth: 'B3', berthStart: 930, pending: ['pilot_booked'] },
  // --- Duqm: phone, VHF and WhatsApp; berth plan typed in at the berthing meeting ---
  { port: 'OMDQM', ref: 'DQM-0377', source: 'manual', vessel: 'MV Sample Nadir', mmsi: 461000201, imo: '9900201', shipType: 'Tanker', loa: 190, draught: 11, agent: G, cargo: 'tanker',
    declared: 560, ops: 360, arrive: 585, track: { bearing: 80, legs: [[0, 12]] }, berth: 'Q1', berthStart: 630,
    log: [
      { at: -420, channel: 'phone', party: 'agent', text: 'Agent phoned the harbour master: tanker, ETA 09:20.' },
      { at: 270, channel: 'in_person', party: 'port_control', text: 'Morning berthing meeting: Nadir to Q1 at 10:30.' },
    ] },
  { port: 'OMDQM', ref: 'DQM-0380', source: 'manual', vessel: 'MV Sample Falcon', mmsi: 461000202, imo: '9900202', shipType: 'Ro-ro', loa: 200, draught: 9, agent: A, cargo: 'general',
    declared: 840, ops: 170, arrive: 1010, track: { bearing: 150, legs: [[0, 14], [200, 10.5]], history: 1100 }, pending: ['documents', 'berth_confirmed', 'pilot_booked'],
    cause: 'Adverse weather, route changed',
    log: [{ at: 200, channel: 'phone', party: 'agent', text: 'Agent phoned: ro-ro, ETA 14:00. Berth not discussed yet.' }] },
  { port: 'OMDQM', ref: 'DQM-0384', source: 'manual', vessel: 'MV Sample Tern', mmsi: 461000203, imo: '9900203', shipType: 'Bulk carrier', loa: 190, draught: 11.5, agent: C, cargo: 'bulk',
    declared: 1200, ops: 420, arrive: 1195, track: { bearing: 40, legs: [[0, 12.5]] }, berth: 'Q2', berthStart: 1230, pending: ['pilot_booked'],
    log: [{ at: 250, channel: 'whatsapp', party: 'agent', text: 'Agent on WhatsApp: bulk carrier, ETA 20:00.' }] },
  // --- Salalah: calls and approvals come from the Single Window --------------
  { port: 'OMSLL', ref: '2026/0498', source: 'msw', vessel: 'MV Sample Mirbat', mmsi: 461000300, imo: '9900300', shipType: 'Container ship, 8,000 TEU', loa: 330, draught: 14, agent: C, cargo: 'container',
    declared: -100, ops: 700, berth: 'B2', berthStart: -60, status: 'alongside', release: [600, 640] },
  { port: 'OMSLL', ref: '2026/0502', source: 'msw', vessel: 'MV Sample Dhofar', mmsi: 461000301, imo: '9900301', shipType: 'Container ship, 6,100 TEU', loa: 300, draught: 13.5, agent: A, cargo: 'container',
    declared: 450, ops: 480, arrive: 520, track: { bearing: 200, legs: [[0, 15], [300, 12]] }, berth: 'B2', berthStart: 480, cause: 'Queue at the pilot station' },
  { port: 'OMSLL', ref: '2026/0505', source: 'msw', vessel: 'MV Sample Qara', mmsi: 461000302, imo: '9900302', shipType: 'Container ship, 3,400 TEU', loa: 260, draught: 12, agent: G, cargo: 'container',
    declared: 700, ops: 420, arrive: 705, track: { bearing: 170, legs: [[0, 14]] }, berth: 'B1', berthStart: 730, pending: ['pilot_booked'] },
  { port: 'OMSLL', ref: '2026/0509', source: 'msw', vessel: 'MV Sample Raysut', mmsi: 461000303, imo: '9900303', shipType: 'Container ship, 4,800 TEU', loa: 294, draught: 13, agent: C, cargo: 'container',
    declared: 960, ops: 420, arrive: 1020, track: { bearing: 230, legs: [[0, 14.5], [500, 12.5]] }, berth: 'B3', berthStart: 990, pending: ['documents', 'pilot_booked'] },
]

export const DAY_START_MINUTE = 330 // the demo opens at 05:30 local time
export const TZ_OFFSET_MIN = 240 // Asia/Muscat, UTC+4, no daylight saving
