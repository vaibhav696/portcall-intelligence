import { useEffect, useState } from 'react'
import { Button, InlineNotification, Slider, Tag, Toggle } from '@carbon/react'
import { useCurrentPort, useSetIntegration, useSetThreshold } from '../api/hooks'
import { useSession } from '../lib/session'

const SYSTEMS: { id: string; name: string; text: string; required?: boolean }[] = [
  { id: 'msw', name: 'MSW/PCS', text: 'Vessel master, SCN, PAN, AC, DC and approvals. System of record.', required: true },
  { id: 'ais', name: 'AIS provider', text: 'Live position, speed and heading for arrival prediction.', required: true },
  { id: 'weather', name: 'Weather and tide', text: 'Marine conditions that limit arrival and movement.' },
  { id: 'pms', name: 'Port Management System', text: 'Actual movements, berth schedule and occupancy.' },
  { id: 'tos', name: 'Terminal Operating System', text: 'Cargo progress and expected handling completion.' },
  { id: 'marine', name: 'Marine, pilotage and tugs', text: 'Pilot and tug assignments and movement windows.' },
]

const FEATURES: { id: keyof NonNullable<ReturnType<typeof useCurrentPort>>['features']; name: string; needs: string }[] = [
  { id: 'predicted_eta', name: 'Predicted ETA and delay risk', needs: 'MSW/PCS and AIS' },
  { id: 'berth_conflicts', name: 'Berth conflicts and options', needs: 'PMS' },
  { id: 'berth_planner', name: 'Berth Planner', needs: 'PMS' },
  { id: 'release_forecast', name: 'Berth release forecast', needs: 'PMS and TOS' },
  { id: 'nautical_checks', name: 'Pilot and tug checks', needs: 'Marine systems' },
  { id: 'congestion', name: 'Departure and congestion prediction', needs: 'PMS' },
]

export default function PortSettings() {
  const port = useCurrentPort()
  const { role } = useSession()
  const setIntegration = useSetIntegration()
  const setThreshold = useSetThreshold()
  const [thr, setThr] = useState(port?.eta_threshold_minutes ?? 120)
  useEffect(() => setThr(port?.eta_threshold_minutes ?? 120), [port?.eta_threshold_minutes])
  const pa = role === 'port_authority'
  if (!port) return null
  const enabled = (id: string) => port.integrations.find((i) => i.system === id)?.enabled ?? false

  return (
    <div className="pc-page pc-stack">
      <div className="pc-page__header" style={{ marginBottom: 0 }}>
        <div>
          <h1>Port Settings</h1>
          <p>{port.name} · the systems connected here decide what the port can use</p>
        </div>
      </div>
      {!pa && <InlineNotification kind="info" lowContrast hideCloseButton title="View only." subtitle="Port Admin and Port Authority users can change settings." />}
      {(setIntegration.isError || setThreshold.isError) && (
        <InlineNotification kind="error" lowContrast title="Not saved." subtitle={String((setIntegration.error ?? setThreshold.error)?.message)} />
      )}

      <section aria-labelledby="int-h" data-tour="integrations">
        <h2 id="int-h" className="cds--type-heading-03" style={{ marginBottom: '1rem' }}>Integrations</h2>
        <div className="pc-settings">
          {SYSTEMS.map((s) => (
            <div key={s.id}>
              <h3>{s.name}</h3>
              <p>{s.text}</p>
              <Toggle id={`int-${s.id}`} size="sm" labelText={`${s.name} connected`} hideLabel labelA="Not connected" labelB="Connected"
                toggled={enabled(s.id)} disabled={!pa || s.required || setIntegration.isPending}
                onToggle={(on) => setIntegration.mutate({ system: s.id, enabled: on })} />
              {s.required && <Tag type="cool-gray" size="sm">Required</Tag>}
            </div>
          ))}
        </div>
      </section>

      <section aria-labelledby="feat-h">
        <h2 id="feat-h" className="cds--type-heading-03" style={{ marginBottom: '1rem' }}>Features available at this port</h2>
        <div className="pc-settings">
          {FEATURES.map((f) => (
            <div key={f.id}>
              <h3>{f.name}</h3>
              <p>Needs {f.needs}</p>
              <Tag type={port.features[f.id] ? 'green' : 'gray'} size="sm">{port.features[f.id] ? 'On' : 'Off'}</Tag>
            </div>
          ))}
        </div>
      </section>

      <section aria-labelledby="rule-h" className="pc-panel" style={{ padding: '1rem', maxWidth: '40rem' }}>
        <h2 id="rule-h" className="cds--type-heading-03" style={{ margin: '0 0 0.5rem' }}>Alert rules</h2>
        <p className="pc-sub" style={{ marginBottom: '1rem' }}>A prediction that moves this far from the declared ETA counts as a material change, turns the call high risk and alerts the agent, Port Authority and Marine Department.</p>
        <Slider id="thr" labelText="ETA change threshold (minutes)" min={30} max={480} step={30} value={thr} disabled={!pa}
          onChange={({ value }) => setThr(value)} />
        <Button size="sm" style={{ marginTop: '1rem' }} disabled={!pa || thr === port.eta_threshold_minutes || setThreshold.isPending}
          onClick={() => setThreshold.mutate(thr)}>Save threshold</Button>
      </section>
    </div>
  )
}
