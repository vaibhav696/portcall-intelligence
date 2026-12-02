import { useNavigate } from 'react-router-dom'
import { DataTableSkeleton, InlineNotification } from '@carbon/react'
import { useCurrentPort, useSchedule } from '../api/hooks'
import { usePortTime } from '../lib/format'

const HOURS = 20 // visible window: 2 h back, 18 h ahead

export default function BerthPlanner() {
  const port = useCurrentPort()
  const enabled = port?.features.berth_planner ?? false
  const schedule = useSchedule(enabled)
  const navigate = useNavigate()
  const { time } = usePortTime()

  if (port && !enabled) {
    return (
      <div className="pc-page">
        <div className="pc-page__header"><div><h1>Berth Planner</h1><p>{port.name}</p></div></div>
        <InlineNotification kind="info" lowContrast hideCloseButton title="Not available at this port."
          subtitle="The berth planner needs data from the Port Management System. Connect PMS in Port Settings to switch it on." />
      </div>
    )
  }

  const data = schedule.data
  const now = data ? +new Date(data.now) : Date.now()
  const t0 = Math.floor((now - 2 * 3600_000) / 3600_000) * 3600_000
  const t1 = t0 + HOURS * 3600_000
  const X = (iso: string | number) => Math.max(0, Math.min(100, ((+new Date(iso) - t0) / (t1 - t0)) * 100))
  const W = (a: string | number, b: string | number) => Math.max(0.6, X(b) - X(a))
  const ticks = Array.from({ length: HOURS / 2 + 1 }, (_, i) => t0 + i * 2 * 3600_000)

  return (
    <div className="pc-page">
      <div className="pc-page__header">
        <div>
          <h1>Berth Planner</h1>
          <p>{port?.name} · next 18 hours · confirmed occupancy from PMS, predictions are hatched</p>
        </div>
      </div>
      {schedule.isLoading && <DataTableSkeleton rowCount={5} columnCount={2} showHeader={false} showToolbar={false} />}
      {data && (
        <section className="pc-panel" data-tour="gantt">
          <div className="pc-gantt">
            <div className="pc-gantt__inner">
              <div className="pc-gantt__axis">
                <span />
                <div className="ticks">
                  {ticks.map((t) => <span key={t} style={{ left: `${X(t)}%` }}>{time(new Date(t).toISOString())}</span>)}
                </div>
              </div>
              {data.rows.map((r) => (
                <div className="pc-gantt__row" key={r.code}>
                  <div className="label">
                    <strong>{r.code === 'unassigned' ? 'No berth set' : `Berth ${r.code}`}</strong>
                    <span>{r.max_loa_m ? `${r.max_loa_m} m LOA · ${r.max_draught_m} m` : 'Predicted arrivals'}</span>{r.cargo_types.length > 0 && <span>{r.cargo_types.join(', ')}</span>}
                  </div>
                  <div className="track">
                    {r.bars.map((b) => (
                      <span key={`${b.call_id}-${b.start}`}>
                        <button type="button" className={`pc-bar pc-bar--${b.kind}`}
                          style={{ left: `${X(b.start)}%`, width: `${W(b.start, b.end)}%` }}
                          onClick={() => navigate(`/calls/${b.call_id}`)}
                          aria-label={`${b.label}, ${b.kind}, ${time(b.start)} to ${time(b.end)}`}>
                          <strong>{b.label}</strong>{time(b.start)}–{time(b.end)}
                        </button>
                        {b.release_from && b.release_to && (
                          <span className="pc-release" style={{ left: `${X(b.release_from)}%`, width: `${W(b.release_from, b.release_to)}%` }} title="Predicted release window (TOS)" />
                        )}
                        {b.conflict_until && b.planned_start && (
                          <span className="pc-conflict" style={{ left: `${X(b.planned_start)}%`, width: `${W(b.planned_start, b.conflict_until)}%` }}
                            title={`Planned from ${time(b.planned_start)} but the berth is busy until ${time(b.conflict_until)}`} />
                        )}
                      </span>
                    ))}
                  </div>
                </div>
              ))}
              <div className="pc-now" style={{ left: `calc(9rem + (100% - 9rem) * ${X(now) / 100})` }} aria-hidden="true" />
            </div>
          </div>
          <div className="pc-legend">
            <span><i style={{ background: 'var(--cds-background-inverse)' }} />Alongside or confirmed</span>
            <span><i style={{ background: 'var(--cds-interactive)' }} />Planned in PMS</span>
            <span><i style={{ background: 'repeating-linear-gradient(45deg, transparent, transparent 3px, var(--cds-support-info) 3px, var(--cds-support-info) 5px)' }} />Predicted release (TOS)</span>
            <span><i style={{ background: 'repeating-linear-gradient(45deg, var(--cds-support-error), var(--cds-support-error) 3px, transparent 3px, transparent 6px)' }} />Berth busy when planned</span>
            <span><i style={{ background: 'var(--pc-brand)', width: '2px' }} />Now</span>
          </div>
        </section>
      )}
    </div>
  )
}
