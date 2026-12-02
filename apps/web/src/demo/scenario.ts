// Demo scenario, mirrored from services/portcall/portcall/scenario.py.
// All names, identifiers, coordinates and times are sample data. Times are minutes
// after local midnight of the scenario day; negative means the day before.

export interface PortSpec {
  code: string
  name: string
  pilot: [number, number] // lat, lon
  anchorage: [number, number]
  systems: string[]
  berths: { code: string; loa: number; draught: number; cargo: string[]; lat: number; lon: number }[]
}

export interface CallSpec {
  port: string
  scn: string
  vessel: string
  mmsi: number
  imo: string
  shipType: string
  loa: number
  draught: number
  agent: string
  cargo: string
  declared: number
  ops: number
  arrive?: number
  track?: { bearing: number; legs: [number, number][]; history?: number }
  berth?: string
  berthStart?: number
  status?: 'expected' | 'alongside'
  release?: [number, number]
  pan?: string
  ac?: string
  cause?: string
}

const ALL = ['msw', 'ais', 'weather', 'pms', 'tos', 'marine']

export const PORTS: PortSpec[] = [
  {
    code: 'OMSOH', name: 'Port of Sohar', pilot: [24.6, 56.72], anchorage: [24.64, 56.7], systems: ALL,
    berths: [
      { code: 'B1', loa: 300, draught: 14, cargo: ['container', 'general'], lat: 24.513, lon: 56.623 },
      { code: 'B2', loa: 280, draught: 13.5, cargo: ['container', 'bulk'], lat: 24.509, lon: 56.629 },
      { code: 'B3', loa: 260, draught: 12.5, cargo: ['container', 'tanker'], lat: 24.505, lon: 56.635 },
      { code: 'B4', loa: 220, draught: 11, cargo: ['general', 'container'], lat: 24.501, lon: 56.641 },
    ],
  },
  { code: 'OMDQM', name: 'Port of Duqm', pilot: [19.64, 57.77], anchorage: [19.68, 57.8], systems: ['msw', 'ais', 'weather'], berths: [] },
  {
    code: 'OMSLL', name: 'Port of Salalah', pilot: [16.9, 54.04], anchorage: [16.87, 54.08], systems: ALL,
    berths: [
      { code: 'B1', loa: 400, draught: 16, cargo: ['container'], lat: 16.948, lon: 54.001 },
      { code: 'B2', loa: 400, draught: 16, cargo: ['container'], lat: 16.944, lon: 54.006 },
      { code: 'B3', loa: 400, draught: 16, cargo: ['container'], lat: 16.94, lon: 54.011 },
    ],
  },
]

const A = 'Sample Agency', G = 'Gulf Marine Agency', C = 'Coastal Agency'

export const CALLS: CallSpec[] = [
  { port: 'OMSOH', scn: '2026/0398', vessel: 'MV Sample Cobalt', mmsi: 461000107, imo: '9900107', shipType: 'Container ship', loa: 250, draught: 12, agent: C, cargo: 'container',
    declared: -200, ops: 900, berth: 'B1', berthStart: -120, status: 'alongside', release: [720, 840] },
  { port: 'OMSOH', scn: '2026/0399', vessel: 'MV Sample Delta', mmsi: 461000108, imo: '9900108', shipType: 'General cargo', loa: 160, draught: 8.5, agent: G, cargo: 'general',
    declared: -150, ops: 800, berth: 'B4', berthStart: -60, status: 'alongside', release: [740, 820] },
  { port: 'OMSOH', scn: '2026/0412', vessel: 'MV Sample Meridian', mmsi: 461000101, imo: '9900101', shipType: 'Container ship, 2,800 TEU', loa: 222, draught: 11.5, agent: A, cargo: 'container',
    declared: 480, ops: 390, arrive: 470, track: { bearing: 330, legs: [[0, 12.4]] }, berth: 'B1', berthStart: 510, ac: 'submitted' },
  { port: 'OMSOH', scn: '2026/0418', vessel: 'MV Sample Pearl', mmsi: 461000102, imo: '9900102', shipType: 'Bulk carrier', loa: 229, draught: 12.8, agent: G, cargo: 'bulk',
    declared: 1080, ops: 480, arrive: 1350, track: { bearing: 110, legs: [[0, 13.5], [300, 9.8]], history: 1200 }, pan: 'port_approved',
    cause: 'Swell on the approach, speed reduced to 9.8 kn' },
  { port: 'OMSOH', scn: '2026/0409', vessel: 'MV Sample Horizon', mmsi: 461000103, imo: '9900103', shipType: 'General cargo', loa: 180, draught: 9.5, agent: A, cargo: 'general',
    declared: 690, ops: 465, arrive: 735, track: { bearing: 75, legs: [[0, 11]] }, berth: 'B4', berthStart: 720 },
  { port: 'OMSOH', scn: '2026/0401', vessel: 'MV Sample Aurora', mmsi: 461000104, imo: '9900104', shipType: 'Container ship, 1,900 TEU', loa: 200, draught: 10.5, agent: G, cargo: 'container',
    declared: 390, ops: 420, arrive: 375, track: { bearing: 60, legs: [[0, 13]] }, berth: 'B2', berthStart: 420, ac: 'submitted' },
  { port: 'OMSOH', scn: '2026/0421', vessel: 'MV Sample Orion', mmsi: 461000105, imo: '9900105', shipType: 'Tanker', loa: 183, draught: 11, agent: C, cargo: 'tanker',
    declared: 900, ops: 390, arrive: 905, track: { bearing: 100, legs: [[0, 12]] }, berth: 'B3', berthStart: 930 },
  { port: 'OMDQM', scn: '2026/0377', vessel: 'MV Sample Nadir', mmsi: 461000201, imo: '9900201', shipType: 'Tanker', loa: 190, draught: 11, agent: G, cargo: 'tanker',
    declared: 560, ops: 360, arrive: 585, track: { bearing: 80, legs: [[0, 12]] } },
  { port: 'OMDQM', scn: '2026/0380', vessel: 'MV Sample Falcon', mmsi: 461000202, imo: '9900202', shipType: 'Ro-ro', loa: 200, draught: 9, agent: A, cargo: 'general',
    declared: 840, ops: 300, arrive: 1010, track: { bearing: 150, legs: [[0, 14], [200, 10.5]], history: 1100 }, pan: 'port_approved',
    cause: 'Adverse weather, route changed' },
  { port: 'OMDQM', scn: '2026/0384', vessel: 'MV Sample Tern', mmsi: 461000203, imo: '9900203', shipType: 'Bulk carrier', loa: 190, draught: 11.5, agent: C, cargo: 'bulk',
    declared: 1200, ops: 420, arrive: 1195, track: { bearing: 40, legs: [[0, 12.5]] } },
  { port: 'OMSLL', scn: '2026/0498', vessel: 'MV Sample Mirbat', mmsi: 461000300, imo: '9900300', shipType: 'Container ship, 8,000 TEU', loa: 330, draught: 14, agent: C, cargo: 'container',
    declared: -100, ops: 700, berth: 'B2', berthStart: -60, status: 'alongside', release: [600, 640] },
  { port: 'OMSLL', scn: '2026/0502', vessel: 'MV Sample Dhofar', mmsi: 461000301, imo: '9900301', shipType: 'Container ship, 6,100 TEU', loa: 300, draught: 13.5, agent: A, cargo: 'container',
    declared: 450, ops: 480, arrive: 520, track: { bearing: 200, legs: [[0, 15], [300, 12]] }, berth: 'B2', berthStart: 480, cause: 'Queue at the pilot station' },
  { port: 'OMSLL', scn: '2026/0505', vessel: 'MV Sample Qara', mmsi: 461000302, imo: '9900302', shipType: 'Container ship, 3,400 TEU', loa: 260, draught: 12, agent: G, cargo: 'container',
    declared: 700, ops: 420, arrive: 705, track: { bearing: 170, legs: [[0, 14]] }, berth: 'B1', berthStart: 730 },
  { port: 'OMSLL', scn: '2026/0509', vessel: 'MV Sample Raysut', mmsi: 461000303, imo: '9900303', shipType: 'Container ship, 4,800 TEU', loa: 294, draught: 13, agent: C, cargo: 'container',
    declared: 960, ops: 420, arrive: 1020, track: { bearing: 230, legs: [[0, 14.5], [500, 12.5]] }, berth: 'B3', berthStart: 990, pan: 'port_approved' },
]

export const DAY_START_MINUTE = 330 // the demo opens at 05:30 local time
export const TZ_OFFSET_MIN = 240 // Asia/Muscat, UTC+4, no daylight saving
