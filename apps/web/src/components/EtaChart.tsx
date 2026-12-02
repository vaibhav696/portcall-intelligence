import type { CallDetail } from '../api/types'
import { usePortTime } from '../lib/format'

/** How the predicted ETA moved over time, with its confidence band and the reported ETA. */
export function EtaChart({ call }: { call: CallDetail }) {
  const { time } = usePortTime()
  const pts = call.eta_history.map((h) => ({ x: +new Date(h.predicted_at), y: +new Date(h.eta), c: h.confidence_min * 60_000 }))
  if (pts.length < 2) {
    return <p className="pc-sub">The trend appears once the vessel has two or more position-based predictions.</p>
  }
  const W = 560, H = 200, L = 52, R = 12, T = 12, B = 28
  const declared = +new Date(call.reported_eta)
  const ys = pts.flatMap((p) => [p.y - p.c, p.y + p.c]).concat(declared)
  let lo = Math.min(...ys), hi = Math.max(...ys)
  const pad = (hi - lo) * 0.08 || 600_000
  lo -= pad
  hi += pad
  const x0 = pts[0].x, x1 = pts[pts.length - 1].x
  const X = (x: number) => L + ((x - x0) / (x1 - x0 || 1)) * (W - L - R)
  const Y = (y: number) => T + (1 - (y - lo) / (hi - lo)) * (H - T - B)
  const band = pts.map((p) => `${X(p.x)},${Y(p.y + p.c)}`).concat([...pts].reverse().map((p) => `${X(p.x)},${Y(p.y - p.c)}`)).join(' ')
  const line = pts.map((p, i) => `${i ? 'L' : 'M'}${X(p.x)} ${Y(p.y)}`).join('')
  const ticks = [0, 1, 2, 3].map((k) => lo + ((hi - lo) * k) / 3)
  const xt = [0, 0.5, 1].map((f) => x0 + (x1 - x0) * f)
  const last = pts[pts.length - 1]
  return (
    <svg className="pc-chart" viewBox={`0 0 ${W} ${H}`} role="img" aria-label={`Predicted ETA moved from ${time(new Date(pts[0].y).toISOString())} to ${time(new Date(last.y).toISOString())}; reported ${time(call.reported_eta)}`}>
      {ticks.map((t) => (
        <g key={t}>
          <line className="grid" x1={L} x2={W - R} y1={Y(t)} y2={Y(t)} />
          <text x={L - 6} y={Y(t) + 4} textAnchor="end">{time(new Date(t).toISOString())}</text>
        </g>
      ))}
      {xt.map((t, i) => (
        <text key={t} x={X(t)} y={H - 8} textAnchor={i === 0 ? 'start' : i === 2 ? 'end' : 'middle'}>
          {i === 2 ? 'latest' : time(new Date(t).toISOString())}
        </text>
      ))}
      <polygon className="band" points={band} />
      <line className="declared" x1={L} x2={W - R} y1={Y(declared)} y2={Y(declared)} />
      <text x={W - R} y={Y(declared) - 5} textAnchor="end">reported {time(call.reported_eta)}</text>
      <path className="line" d={line} />
      <circle className="end" cx={X(last.x)} cy={Y(last.y)} r="5" />
    </svg>
  )
}
