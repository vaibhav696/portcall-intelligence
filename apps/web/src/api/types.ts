// Mirrors services/portcall/portcall/api/schemas.py

export type Role = 'port_authority' | 'shipping_agent' | 'terminal_operator' | 'marine'
export type Risk = 'high' | 'medium' | 'low'
export type Severity = 'critical' | 'warning' | 'info'

export interface Port {
  code: string
  name: string
  timezone: string
  eta_threshold_minutes: number
  integrations: { system: string; enabled: boolean }[]
  features: Record<'predicted_eta' | 'berth_planner' | 'berth_conflicts' | 'release_forecast' | 'nautical_checks' | 'congestion', boolean>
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
  scn: string
  vessel: string
  imo: string | null
  mmsi: number
  ship_type: string
  agent: string
  cargo_type: string
  status: 'expected' | 'arrived' | 'alongside' | 'departed'
  declared_eta: string
  predicted_eta: string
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
  clearance: { scn: string; pan: string; ac: string; dc: string }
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

export interface CallDetail extends Call {
  cause_note: string | null
  loa_m: number
  draught_m: number
  release_from: string | null
  release_to: string | null
  agreed_window_from: string | null
  agreed_window_to: string | null
  eta_history: { predicted_at: string; eta: string; confidence_min: number }[]
  timeline: { label: string; detail: string; state: 'done' | 'pending' | 'blocked' | 'future' }[]
  options: Option[]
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
