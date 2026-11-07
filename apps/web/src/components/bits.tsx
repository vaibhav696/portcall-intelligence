import { Tag } from '@carbon/react'
import type { Call, Risk } from '../api/types'
import { RISK_LABEL, RISK_TAG, signed } from '../lib/format'

export function RiskTag({ risk, size = 'sm' }: { risk: Risk; size?: 'sm' | 'md' }) {
  return (
    <Tag type={RISK_TAG[risk]} size={size} className={`pc-risk--${risk}`}>
      {RISK_LABEL[risk]}
    </Tag>
  )
}

const STEP = (v: string) => (['approved', 'submitted_ok'].includes(v) ? 'ok' : ['port_approved', 'submitted'].includes(v) ? 'pn' : '')

export function ClearanceSteps({ c }: { c: Call['clearance'] }) {
  const label = `SCN ${c.scn}, PAN ${c.pan.replace('_', ' ')}, arrival declaration ${c.ac.replace('_', ' ')}, departure declaration ${c.dc.replace('_', ' ')}`
  return (
    <span className="pc-steps" role="img" aria-label={label} title={label}>
      <i className={STEP(c.scn)} />
      <i className={STEP(c.pan)} />
      <i className={STEP(c.ac)} />
      <i className={STEP(c.dc)} />
    </span>
  )
}

/** Declared ETA (hollow) against predicted ETA (dot), ±6 h scale. */
export function EtaDelta({ delta, threshold }: { delta: number; threshold: number }) {
  const W = 96
  const c = W / 2
  const x = c + (Math.max(-360, Math.min(360, delta)) / 360) * (c - 6)
  const color = Math.abs(delta) >= threshold ? 'var(--cds-support-error)' : Math.abs(delta) >= 60 ? 'var(--cds-support-warning)' : 'var(--cds-support-success)'
  return (
    <span className="pc-delta">
      <svg width={W} height="16" viewBox={`0 0 ${W} 16`} aria-hidden="true">
        <line x1="4" x2={W - 4} y1="8" y2="8" stroke="var(--cds-border-subtle-01)" strokeWidth="2" />
        <line x1={c} x2={x} y1="8" y2="8" stroke={color} strokeWidth="4" opacity=".45" />
        <rect x={c - 3} y="3" width="6" height="10" fill="var(--cds-layer-01)" stroke="var(--cds-text-secondary)" strokeWidth="1.5" />
        <circle cx={x} cy="8" r="4.5" fill={color} />
      </svg>
      <span className="pc-num">{signed(delta)}</span>
    </span>
  )
}
