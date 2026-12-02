// Mirrors services/portcall/portcall/api/schemas.py

export type Role = 'port_authority' | 'shipping_agent' | 'terminal_operator' | 'marine'
export type Risk = 'high' | 'medium' | 'low'
export type Severity = 'critical' | 'warning' | 'info'

export type Channel = 'vhf' | 'phone' | 'email' | 'whatsapp' | 'in_person' | 'system'
export type Party = 'master' | 'agent' | 'terminal' | 'pilot' | 'port_control' | 'system'
export type CallSource = 'manual' | 'email' | 'pms' | 'msw'
export type UpdateKind = 'eta' | 'arrived' | 'finish' | 'departed' | 'note'

/** One item of a port's own readiness checklist, optionally mapped to a Single Window term. */
export interface ReadinessItem { key: string; label: string; owner: Role; msw_term: string | null }

export interface BerthInfo { code: string; max_loa_m: number; max_draught_m: number; cargo_types: string[] }

export interface Port {
  code: string
  name: string
  timezone: string
  eta_threshold_minutes: number
  /** 0 logbook, 1 planned, 2 connected, 3 single window */
  level: 0 | 1 | 2 | 3
  level_name: string
  /** What the port calls a port call's reference: its own number, or the SCN when MSW is connected. */
  reference_label: string
  integrations: { system: string; enabled: boolean }[]
  features: Record<'predicted_eta' | 'berth_planner' | 'berth_conflicts' | 'release_forecast' | 'nautical_checks' | 'congestion' | 'msw_terms', boolean>
  readiness_items: ReadinessItem[]
  berths: BerthInfo[]
}

export interface Decision {
  option_key: string
  title: string
  accepted: boolean
  reason: string | null
  decided_by: string
  decided_at: string
}

export interface Call {
  id: number
  reference: string
  source: CallSource
  vessel: string
  imo: string | null
  mmsi: number
  ship_type: string
  agent: string
  cargo_type: string
  status: 'expected' | 'arrived' | 'alongside' | 'departed'
  /** Latest ETA reported by people: the agent's notice, or the master, agent or pilot by phone, radio or email. */
  reported_eta: string
  /** AIS prediction when available, otherwise the reported ETA. */
  predicted_eta: string
  eta_source: 'ais' | 'reported' | 'actual'
  confidence_min: number | null
  distance_nm: number | null
  delta_min: number
  berth: string | null
  planned_berth_start: string | null
  berth_ready: string | null
  wait_min: number
  conflict: boolean
  conflict_until: string | null
  risk: Risk
  reason: string
  readiness: { done: number; total: number; next: string | null }
  has_options: boolean
  decision: Decision | null
}

export interface Option {
  key: string
  kind: 'berth' | 'hold' | 'window'
  title: string
  detail: string
  wait_min: number
  berth: string | null
  start: string | null
  window_from: string | null
  window_to: string | null
  recommended: boolean
  checks: string[]
}

export interface ReadinessState extends ReadinessItem { done: boolean; done_at: string | null; done_by: string | null }

export interface CallUpdate { id: number; at: string; kind: UpdateKind | 'created' | 'plan' | 'readiness' | 'system'; channel: Channel; party: Party; text: string; by: string }

export interface CallDetail extends Call {
  cause_note: string | null
  loa_m: number
  draught_m: number
  release_from: string | null
  release_to: string | null
  release_source: 'tos' | 'reported' | null
  agreed_window_from: string | null
  agreed_window_to: string | null
  eta_history: { predicted_at: string; eta: string; confidence_min: number }[]
  timeline: { label: string; detail: string; state: 'done' | 'pending' | 'blocked' | 'future' }[]
  options: Option[]
  readiness_items: ReadinessState[]
  updates: CallUpdate[]
  share_token: string
}

export interface NewCall {
  vessel_name: string
  imo?: string
  ship_type: string
  loa_m: number
  draught_m: number
  cargo_type: string
  agent: string
  reported_eta: string
  ops_hours: number
  reference?: string
  channel: Channel
  note?: string
}

export interface NewUpdate { kind: UpdateKind; channel: Channel; party: Party; time?: string; note?: string }

export interface Contact { id: number; name: string; organisation: string; role: Role; channel: 'email' | 'sms' | 'whatsapp'; address: string }

export interface OutboxMessage { id: number; at: string; channel: Contact['channel']; to: string; name: string; organisation: string; subject: string; body: string; call_id: number | null; link: string | null }

export interface PlanRow { call: string; berth: string; start: string }
export interface PlanImportResult { applied: number; problems: { row: number; call: string; message: string }[] }

/** What anyone with the link can see about one call, without signing in. */
export interface SharedCall {
  reference: string
  reference_label: string
  vessel: string
  ship_type: string
  port: string
  status: Call['status']
  reported_eta: string
  predicted_eta: string
  eta_source: Call['eta_source']
  berth: string | null
  berth_start: string | null
  wait_min: number
  as_of: string
}

export interface Alert {
  id: number
  call_id: number | null
  kind: string
  severity: Severity
  title: string
  body: string
  created_at: string
  acknowledged: boolean
}

export interface BerthBar {
  call_id: number
  label: string
  start: string
  end: string
  kind: 'alongside' | 'confirmed' | 'planned' | 'predicted'
  planned_start: string | null
  release_from: string | null
  release_to: string | null
  conflict_until: string | null
}

export interface Schedule {
  now: string
  plan_source: 'pms' | 'manual'
  rows: { code: string; max_loa_m: number | null; max_draught_m: number | null; cargo_types: string[]; bars: BerthBar[] }[]
}

export interface Summary {
  now: string
  calls: number
  material_eta_changes: number
  conflicts: number | null
  waiting_minutes: number | null
  open_alerts: number
}

export interface Positions {
  type: 'FeatureCollection'
  features: {
    type: 'Feature'
    geometry: { type: 'Point'; coordinates: [number, number] }
    properties: { call_id: number; name: string; risk: Risk; status: string; sog: number | null; cog: number | null }
  }[]
  port: { pilot: [number, number]; anchorage: [number, number]; berths: { code: string; coordinates: [number, number] }[] }
}

export interface WhatIfChange {
  type: 'delay' | 'release' | 'close_berth'
  call_id?: number
  minutes?: number
  berth?: string
  start_in_minutes?: number
  hours?: number
}

export interface WhatIfTotals { waiting_minutes: number; conflicts: number; high_risk: number }

export interface WhatIfCall {
  id: number
  vessel: string
  status: string
  berth: string | null
  eta_before: string
  eta_after: string
  ready_before: string | null
  ready_after: string | null
  wait_before: number
  wait_after: number
  conflict_before: boolean
  conflict_after: boolean
  risk_before: Risk
  risk_after: Risk
  changed: boolean
  recommendation_before: { title: string; wait_min: number } | null
  recommendation: { title: string; wait_min: number } | null
}

export interface WhatIfBar { call_id: number; label: string; berth: string; start: string; end: string; conflict: boolean }

export interface WhatIfResult {
  now: string
  labels: string[]
  baseline: WhatIfTotals
  scenario: WhatIfTotals
  calls: WhatIfCall[]
  timeline: { berths: string[]; before: WhatIfBar[]; after: WhatIfBar[]; closures: { berth: string; start: string; end: string }[] }
}
