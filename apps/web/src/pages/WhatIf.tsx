import { useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import {
  Button,
  ContentSwitcher,
  Dropdown,
  InlineNotification,
  NumberInput,
  Slider,
  Switch,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
  Tag,
} from '@carbon/react'
import { Add, ArrowRight, Close } from '@carbon/icons-react'
import { ApiError } from '../api/client'
import { useCalls, useCurrentPort, useWhatIf } from '../api/hooks'
import type { WhatIfBar, WhatIfChange, WhatIfResult } from '../api/types'
import { RiskTag } from '../components/bits'
import { duration, signed, usePortTime } from '../lib/format'

type Kind = WhatIfChange['type']

// Ready-made scenarios for the Port of Sohar demo (call ids from the demo scenario).
const PRESETS: { label: string; changes: WhatIfChange[] }[] = [
  { label: 'Cobalt finishes 4 h early', changes: [{ type: 'release', call_id: 1, minutes: -240 }] },
  { label: 'Cobalt finishes 2 h late', changes: [{ type: 'release', call_id: 1, minutes: 120 }] },
  { label: 'Meridian arrives 3 h late', changes: [{ type: 'delay', call_id: 3, minutes: 180 }] },
  { label: 'Berth B3 closed for 6 h', changes: [{ type: 'close_berth', berth: 'B3', start_in_minutes: 60, hours: 6 }] },
]

function Delta({ before, after, unit = 'min', lowerIsBetter = true }: { before: number; after: number; unit?: 'min' | 'count'; lowerIsBetter?: boolean }) {
  const d = after - before
  if (d === 0) return <Tag type="gray" size="sm">No change</Tag>
  const good = lowerIsBetter ? d < 0 : d > 0
  const text = unit === 'min' ? signed(d) : `${d > 0 ? '+' : '−'}${Math.abs(d)}`
  return <Tag type={good ? 'green' : 'red'} size="sm">{text}</Tag>
}

function Compare({ result }: { result: WhatIfResult }) {
  const b = result.baseline, s = result.scenario
  const tile = (label: string, before: string, after: string, delta: React.ReactNode) => (
    <div className="pc-kpi">
      <span className="pc-kpi__label">{label}</span>
      <span className="pc-whatif__pair"><span className="pc-whatif__before">{before}</span><ArrowRight size={20} /><span className="pc-kpi__value">{after}</span></span>
      <span>{delta}</span>
    </div>
  )
  return (
    <section className="pc-kpis pc-kpis--3" aria-label="Scenario compared with the live plan">
      {tile('Predicted waiting', duration(b.waiting_minutes), duration(s.waiting_minutes), <Delta before={b.waiting_minutes} after={s.waiting_minutes} />)}
      {tile('Berth conflicts', String(b.conflicts), String(s.conflicts), <Delta before={b.conflicts} after={s.conflicts} unit="count" />)}
      {tile('High-risk calls', String(b.high_risk), String(s.high_risk), <Delta before={b.high_risk} after={s.high_risk} unit="count" />)}
    </section>
  )
}

/** Berth rows with the live plan as outlines and the scenario as solid bars. */
function CompareTimeline({ result }: { result: WhatIfResult }) {
  const { time } = usePortTime()
  const now = +new Date(result.now)
  const t0 = Math.floor((now - 3600_000) / 3600_000) * 3600_000, t1 = t0 + 22 * 3600_000
  const X = (iso: string) => Math.max(0, Math.min(100, ((+new Date(iso) - t0) / (t1 - t0)) * 100))
  const W = (a: string, b: string) => Math.max(0.6, X(b) - X(a))
  const ticks = Array.from({ length: 12 }, (_, i) => t0 + i * 2 * 3600_000)
  const moved = (a: WhatIfBar) => {
    const b = result.timeline.before.find((x) => x.call_id === a.call_id)
    return !b || b.berth !== a.berth || b.start !== a.start || b.end !== a.end
  }
  return (
    <div className="pc-gantt">
      <div className="pc-gantt__inner">
        <div className="pc-gantt__axis">
          <span />
          <div className="ticks">{ticks.map((t) => <span key={t} style={{ left: `${X(new Date(t).toISOString())}%` }}>{time(new Date(t).toISOString())}</span>)}</div>
        </div>
        {result.timeline.berths.map((berth) => (
          <div className="pc-gantt__row" key={berth}>
            <div className="label"><strong>Berth {berth}</strong></div>
            <div className="track">
              {result.timeline.closures.filter((c) => c.berth === berth).map((c) => (
                <span key={c.start} className="pc-closure" style={{ left: `${X(c.start)}%`, width: `${W(c.start, c.end)}%` }}><strong>Closed</strong></span>
              ))}
              {result.timeline.before.filter((b) => b.berth === berth).map((b) => (
                <span key={`b${b.call_id}`} className="pc-ghost" style={{ left: `${X(b.start)}%`, width: `${W(b.start, b.end)}%` }} title={`Live plan: ${b.label} ${time(b.start)}–${time(b.end)}`} />
              ))}
              {result.timeline.after.filter((b) => b.berth === berth).map((b) => (
                <span key={`a${b.call_id}`} className={`pc-bar pc-bar--${b.conflict ? 'conflicted' : 'planned'} ${moved(b) ? 'pc-bar--moved' : ''}`}
                  style={{ left: `${X(b.start)}%`, width: `${W(b.start, b.end)}%`, top: '1rem', height: '2.25rem', cursor: 'default' }}>
                  <strong>{b.label}</strong>{time(b.start)}–{time(b.end)}
                </span>
              ))}
            </div>
          </div>
        ))}
        <div className="pc-now" style={{ left: `calc(9rem + (100% - 9rem) * ${X(result.now) / 100})` }} aria-hidden="true" />
      </div>
    </div>
  )
}

function ImpactTable({ result }: { result: WhatIfResult }) {
  const { time } = usePortTime()
  return (
    <Table size="lg" aria-label="Impact on each call" className="pc-table pc-impact">
      <TableHead>
        <TableRow>
          {['Vessel', 'Arrival', 'Berth ready', 'Wait', 'Risk', 'Recommended now'].map((h) => <TableHeader key={h}>{h}</TableHeader>)}
        </TableRow>
      </TableHead>
      <TableBody>
        {result.calls.map((c) => (
          <TableRow key={c.id} className={c.changed ? 'pc-row--changed' : 'pc-row--same'}>
            <TableCell><Link to={`/calls/${c.id}`}><strong>{c.vessel}</strong></Link><span className="pc-sub">{c.berth ? `Berth ${c.berth}` : 'No berth set'} · {c.status}</span></TableCell>
            <TableCell className="pc-num">{c.eta_before === c.eta_after ? time(c.eta_after) : <>{time(c.eta_before)} → <strong>{time(c.eta_after)}</strong></>}</TableCell>
            <TableCell className="pc-num">{c.ready_before === c.ready_after ? time(c.ready_after) : <>{time(c.ready_before)} → <strong>{time(c.ready_after)}</strong></>}</TableCell>
            <TableCell className="pc-num">{duration(c.wait_after)} {c.changed && <Delta before={c.wait_before} after={c.wait_after} />}</TableCell>
            <TableCell>{c.risk_before === c.risk_after ? <RiskTag risk={c.risk_after} /> : <span className="pc-delta"><RiskTag risk={c.risk_before} /><ArrowRight size={14} /><RiskTag risk={c.risk_after} /></span>}</TableCell>
            <TableCell>
              {c.recommendation
                ? <>{c.recommendation.title}<span className="pc-sub">{c.recommendation_before && c.recommendation_before.title !== c.recommendation.title ? `Was: ${c.recommendation_before.title}` : `Expected wait ${duration(c.recommendation.wait_min)}`}</span></>
                : c.recommendation_before ? <span className="pc-sub">No action needed any more</span> : <span className="pc-sub">–</span>}
            </TableCell>
          </TableRow>
        ))}
      </TableBody>
    </Table>
  )
}

export default function WhatIf() {
  const port = useCurrentPort()
  const callsData = useCalls().data
  const calls = useMemo(() => callsData ?? [], [callsData])
  const [changes, setChanges] = useState<WhatIfChange[]>([])
  const [kind, setKind] = useState<Kind>('delay')
  const [callId, setCallId] = useState<number | null>(null)
  const [minutes, setMinutes] = useState(120)
  const [berth, setBerth] = useState<string | null>(null)
  const [startIn, setStartIn] = useState(1)
  const [hours, setHours] = useState(4)
  const result = useWhatIf(changes)
  const pms = port?.features.berth_planner ?? false
  const berths = useMemo(() => [...new Set(calls.map((c) => c.berth).filter(Boolean) as string[])].sort(), [calls])

  const candidates = calls.filter((c) => (kind === 'delay' ? c.status === 'expected' : c.berth != null))
  const selected = candidates.find((c) => c.id === callId) ?? null
  const canAdd = kind === 'close_berth' ? !!berth : !!selected

  const add = () => {
    if (kind === 'close_berth' && berth) setChanges([...changes, { type: kind, berth, start_in_minutes: startIn * 60, hours }])
    else if (selected) setChanges([...changes, { type: kind, call_id: selected.id, minutes }])
  }
  const err = result.error instanceof ApiError ? result.error.message : result.error ? 'The scenario could not be run.' : null
  const data = changes.length ? result.data : undefined

  return (
    <div className="pc-page">
      <div className="pc-page__header">
        <div>
          <h1>What-if simulator</h1>
          <p>{port?.name} · try a change before you make it. Nothing here changes the live plan.</p>
        </div>
      </div>

      <div className="pc-whatif">
        <section className="pc-panel pc-whatif__builder" data-tour="whatif" aria-labelledby="sc-h">
          <div className="pc-panel__head"><h2 id="sc-h">Scenario</h2>{changes.length > 0 && <Button kind="ghost" size="sm" onClick={() => setChanges([])}>Clear</Button>}</div>
          <div className="pc-panel__body pc-stack" style={{ gap: '1rem', paddingBottom: '1rem' }}>
            {port?.code === 'OMSOH' && (
              <div>
                <p className="pc-kpi__label" style={{ marginBottom: '.5rem' }}>Try one</p>
                <div className="pc-presets">
                  {PRESETS.filter((p) => pms || p.changes.every((c) => c.type === 'delay')).map((p) => (
                    <button type="button" key={p.label} className="pc-preset" onClick={() => setChanges(p.changes)}>{p.label}</button>
                  ))}
                </div>
              </div>
            )}

            <div className="pc-whatif__form">
              <p className="pc-kpi__label">Or build your own</p>
              <ContentSwitcher size="sm" selectedIndex={['delay', 'release', 'close_berth'].indexOf(kind)}
                onChange={({ name }) => { setKind(name as Kind); setCallId(null) }}>
                <Switch name="delay" text="Arrival" />
                <Switch name="release" text="Release" disabled={!pms} />
                <Switch name="close_berth" text="Closure" disabled={!pms} />
              </ContentSwitcher>
              {kind !== 'close_berth' ? (
                <>
                  <Dropdown id="wi-call" titleText={kind === 'delay' ? 'Vessel arriving' : 'Vessel holding the berth'} label="Choose a vessel" size="md"
                    items={candidates} itemToString={(c) => (c ? `${c.vessel}${c.berth ? ` · ${c.berth}` : ''}` : '')}
                    selectedItem={selected} onChange={({ selectedItem }) => setCallId(selectedItem?.id ?? null)} />
                  <Slider id="wi-min" hideTextInput labelText={`${kind === 'delay' ? 'Arrives' : 'Leaves the berth'} ${minutes === 0 ? 'as planned' : `${duration(Math.abs(minutes))} ${minutes > 0 ? 'later' : 'earlier'}`}`}
                    min={-360} max={720} step={15} value={minutes} onChange={({ value }) => setMinutes(value)} formatLabel={(v) => (v === 0 ? '0' : `${v > 0 ? '+' : '−'}${Math.abs(v) / 60} h`)} />
                </>
              ) : (
                <>
                  <Dropdown id="wi-berth" titleText="Berth" label="Choose a berth" size="md" items={berths} itemToString={(b) => (b ? `Berth ${b}` : '')}
                    selectedItem={berth} onChange={({ selectedItem }) => setBerth(selectedItem ?? null)} />
                  <div className="pc-whatif__nums">
                    <NumberInput id="wi-start" label="Starting in (hours)" min={0} max={24} value={startIn} onChange={(_, { value }) => setStartIn(Number(value) || 0)} />
                    <NumberInput id="wi-hours" label="For (hours)" min={1} max={48} value={hours} onChange={(_, { value }) => setHours(Number(value) || 1)} />
                  </div>
                </>
              )}
              <Button size="md" kind="tertiary" renderIcon={Add} disabled={!canAdd || changes.length >= 10} onClick={add}>Add to scenario</Button>
            </div>

            {changes.length > 0 && (
              <div>
                <p className="pc-kpi__label" style={{ marginBottom: '.5rem' }}>In this scenario</p>
                <ul className="pc-changes">
                  {changes.map((_, i) => (
                    <li key={i}>
                      <span>{data?.labels[i] ?? '…'}</span>
                      <button type="button" aria-label={`Remove ${data?.labels[i] ?? 'change'}`} onClick={() => setChanges(changes.filter((_, j) => j !== i))}><Close size={16} /></button>
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </div>
        </section>

        <div className="pc-whatif__results">
          {err && <InlineNotification kind="error" lowContrast hideCloseButton title="Scenario not run." subtitle={err} />}
          {!changes.length ? (
            <section className="pc-panel pc-empty">
              <h2>What happens if…?</h2>
              <p>Pick a ready-made scenario or build your own. The simulator re-runs berth availability, conflicts, risk and the recommended options with your change, and shows what moves.</p>
              <ul>
                <li>A vessel arrives later or earlier than predicted.</li>
                <li>Cargo work on a berth finishes later or earlier.</li>
                <li>A berth is closed for maintenance.</li>
              </ul>
            </section>
          ) : data && (
            <>
              <Compare result={data} />
              {pms && (
                <section className="pc-panel" style={{ marginBottom: '1.5rem' }}>
                  <div className="pc-panel__head"><h2>Berth plan with this scenario</h2><span>Outline: live plan · solid: scenario</span></div>
                  <CompareTimeline result={data} />
                  <div className="pc-legend">
                    <span><i style={{ border: '1px dashed var(--cds-border-strong-01)' }} />Live plan</span>
                    <span><i style={{ background: 'var(--cds-interactive)' }} />Scenario</span>
                    <span><i style={{ background: 'var(--cds-interactive)', outline: '2px solid var(--pc-brand)' }} />Moved by the scenario</span>
                    <span><i style={{ background: 'var(--cds-support-error)' }} />Conflict</span>
                    <span><i style={{ background: 'repeating-linear-gradient(45deg, var(--cds-text-secondary), var(--cds-text-secondary) 3px, transparent 3px, transparent 6px)' }} />Berth closed</span>
                  </div>
                </section>
              )}
              <section className="pc-panel">
                <div className="pc-panel__head"><h2>Impact on each call</h2><span>{data.calls.filter((c) => c.changed).length} of {data.calls.length} calls change</span></div>
                <div style={{ overflowX: 'auto' }}><ImpactTable result={data} /></div>
              </section>
            </>
          )}
        </div>
      </div>
    </div>
  )
}
