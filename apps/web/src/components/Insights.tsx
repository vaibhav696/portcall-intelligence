import { useAccuracy, useCurrentPort, useSchedule } from '../api/hooks'
import type { Call, Schedule } from '../api/types'
import { duration, RISK_LABEL } from '../lib/format'
import { DEMO } from '../api/client'

const RISK_FILL = { high: 'var(--cds-support-error)', medium: 'var(--cds-support-warning)', low: 'var(--cds-support-success)' } as const

/** Horizontal bars: predicted wait before berthing, per vessel. */
function WaitingChart({ calls }: { calls: Call[] }) {
  const rows = calls.filter((c) => c.status !== 'alongside' && c.berth).sort((a, b) => b.wait_min - a.wait_min).slice(0, 6)
  if (!rows.length) return <p className="pc-sub">No vessel has a berth plan yet.</p>
  const max = Math.max(60, ...rows.map((r) => r.wait_min))
  const W = 340, L = 84, R = 54, rowH = 30
  const H = rows.length * rowH + 22
  const X = (m: number) => L + (m / max) * (W - L - R)
  const ticks = [0, max / 2, max].map((t) => Math.round(t / 30) * 30)
  return (
    <svg className="pc-chart" viewBox={`0 0 ${W} ${H}`} role="img" aria-label={`Predicted waiting: ${rows.map((r) => `${r.vessel} ${duration(r.wait_min)}`).join(', ')}`}>
      {ticks.map((t) => (
        <g key={t}>
          <line className="grid" x1={X(t)} x2={X(t)} y1={0} y2={H - 18} />
          <text x={X(t)} y={H - 4} textAnchor="middle">{t ? duration(t) : '0'}</text>
        </g>
      ))}
      {rows.map((r, i) => (
        <g key={r.id} transform={`translate(0 ${i * rowH})`}>
          <text x={L - 8} y={18} textAnchor="end">{r.vessel.replace('MV Sample ', '')}</text>
          <rect x={L} y={6} width={Math.max(2, X(r.wait_min) - L)} height={16} fill={RISK_FILL[r.risk]} rx="2" />
          <text x={X(r.wait_min) + 6} y={18}>{r.wait_min ? duration(r.wait_min) : 'None'}</text>
        </g>
      ))}
    </svg>
  )
}

/** Share of the next 24 hours each berth is occupied or planned. */
function OccupancyChart({ schedule }: { schedule: Schedule }) {
  const now = +new Date(schedule.now), end = now + 24 * 3600_000
  const rows = schedule.rows.filter((r) => r.code !== 'unassigned').map((r) => {
    const parts = { held: 0, planned: 0 }
    for (const b of r.bars) {
      const s = Math.max(now, +new Date(b.start)), e = Math.min(end, +new Date(b.end))
      if (e <= s) continue
      if (b.kind === 'planned') parts.planned += e - s
      else parts.held += e - s
    }
    const total = 24 * 3600_000
    return { code: r.code, held: Math.min(1, parts.held / total), planned: Math.min(1 - Math.min(1, parts.held / total), parts.planned / total) }
  })
  const W = 340, L = 34, R = 40, rowH = 30, H = rows.length * rowH + 22
  const X = (f: number) => L + f * (W - L - R)
  return (
    <svg className="pc-chart" viewBox={`0 0 ${W} ${H}`} role="img" aria-label={`Berth occupancy next 24 hours: ${rows.map((r) => `${r.code} ${Math.round((r.held + r.planned) * 100)}%`).join(', ')}`}>
      {[0, 0.5, 1].map((t) => (
        <g key={t}>
          <line className="grid" x1={X(t)} x2={X(t)} y1={0} y2={H - 18} />
          <text x={X(t)} y={H - 4} textAnchor="middle">{Math.round(t * 100)}%</text>
        </g>
      ))}
      {rows.map((r, i) => (
        <g key={r.code} transform={`translate(0 ${i * rowH})`}>
          <text x={L - 8} y={18} textAnchor="end">{r.code}</text>
          <rect x={L} y={6} width={W - L - R} height={16} fill="var(--cds-layer-accent-01)" rx="2" />
          <rect x={L} y={6} width={X(r.held) - L} height={16} fill="var(--cds-background-inverse)" rx="2" />
          <rect x={X(r.held)} y={6} width={X(r.held + r.planned) - X(r.held)} height={16} fill="var(--cds-interactive)" />
          <text x={W - R + 6} y={18}>{Math.round((r.held + r.planned) * 100)}%</text>
        </g>
      ))}
    </svg>
  )
}

/** How far off the predicted ETA was, by hours before arrival (backtest on the demo tracks). */
function AccuracyChart() {
  const acc = useAccuracy().data
  if (!acc?.length) return <p className="pc-sub">Not enough tracks to backtest yet.</p>
  const pts = [...acc].sort((a, b) => b.hours_before - a.hours_before)
  const W = 340, H = 180, L = 40, R = 12, T = 12, B = 26
  const maxH = pts[0].hours_before, maxE = Math.max(30, ...pts.map((p) => p.p90_error_min)) * 1.15
  // Evenly spaced categories read better than a linear hour axis bunched near arrival.
  const X = (h: number) => L + (pts.findIndex((p) => p.hours_before === h) / Math.max(1, pts.length - 1)) * (W - L - R)
  const Y = (e: number) => T + (1 - e / maxE) * (H - T - B)
  const line = pts.map((p, i) => `${i ? 'L' : 'M'}${X(p.hours_before)} ${Y(p.mean_abs_error_min)}`).join('')
  const area = `${line}L${X(pts[pts.length - 1].hours_before)} ${Y(0)}L${X(pts[0].hours_before)} ${Y(0)}Z`
  const yt = [0, maxE / 2, maxE].map((v) => Math.round(v / 10) * 10)
  return (
    <svg className="pc-chart" viewBox={`0 0 ${W} ${H}`} role="img" aria-label={`ETA error falls from ${pts[0].mean_abs_error_min} minutes ${maxH} hours out to ${pts[pts.length - 1].mean_abs_error_min} minutes 1 hour out`}>
      {yt.map((v) => (
        <g key={v}>
          <line className="grid" x1={L} x2={W - R} y1={Y(v)} y2={Y(v)} />
          <text x={L - 6} y={Y(v) + 4} textAnchor="end">{v} m</text>
        </g>
      ))}
      {pts.map((p) => (
        <g key={p.hours_before}>
          <line x1={X(p.hours_before)} x2={X(p.hours_before)} y1={Y(p.mean_abs_error_min)} y2={Y(p.p90_error_min)} stroke="var(--cds-text-secondary)" strokeWidth="1.5" />
          <text x={X(p.hours_before)} y={H - 6} textAnchor="middle">{p.hours_before} h</text>
        </g>
      ))}
      <path d={area} fill="var(--cds-support-info)" opacity=".14" />
      <path d={line} fill="none" stroke="var(--cds-support-info)" strokeWidth="2.4" />
      {pts.map((p) => <circle key={p.hours_before} cx={X(p.hours_before)} cy={Y(p.mean_abs_error_min)} r="4" fill="var(--cds-support-info)" stroke="var(--cds-layer-01)" strokeWidth="2" />)}
    </svg>
  )
}

export function Insights({ calls }: { calls: Call[] }) {
  const port = useCurrentPort()
  const planning = port?.features.berth_planner ?? false
  const schedule = useSchedule(planning).data
  const riskCounts = (['high', 'medium', 'low'] as const).map((r) => ({ r, n: calls.filter((c) => c.status !== 'alongside' && c.risk === r).length }))
  return (
    <section className="pc-insights" aria-label="Insights" data-tour="insights">
      <div className="pc-panel">
        <div className="pc-panel__head"><h2>Waiting before berthing</h2><span>By vessel</span></div>
        <div className="pc-panel__body">
          {planning ? <WaitingChart calls={calls} /> : <p className="pc-sub">Add the port’s berths to see waiting. Risk mix today: {riskCounts.map((x) => `${x.n} ${RISK_LABEL[x.r].toLowerCase()}`).join(', ')}.</p>}
        </div>
      </div>
      <div className="pc-panel">
        <div className="pc-panel__head"><h2>Berth occupancy</h2><span>Next 24 hours</span></div>
        <div className="pc-panel__body">
          {planning && schedule ? <><OccupancyChart schedule={schedule} /><p className="pc-sub"><span className="pc-key" style={{ background: 'var(--cds-background-inverse)' }} />Alongside or confirmed <span className="pc-key" style={{ background: 'var(--cds-interactive)' }} />Planned <span className="pc-key" style={{ background: 'var(--cds-layer-accent-01)' }} />Free</p></> : <p className="pc-sub">Add the port’s berths to see occupancy.</p>}
        </div>
      </div>
      {DEMO && (
        <div className="pc-panel">
          <div className="pc-panel__head"><h2>ETA accuracy</h2><span>Error by hours to arrival</span></div>
          <div className="pc-panel__body"><AccuracyChart /><p className="pc-sub">Mean error with a whisker to the 90th percentile. Backtest of the ETA model on every demo vessel track.</p></div>
        </div>
      )}
    </section>
  )
}
