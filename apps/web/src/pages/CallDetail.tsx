import { useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import {
  Breadcrumb,
  BreadcrumbItem,
  Button,
  InlineNotification,
  Modal,
  ProgressIndicator,
  ProgressStep,
  RadioButton,
  RadioButtonGroup,
  SkeletonText,
  Tag,
  TextArea,
  ToastNotification,
} from '@carbon/react'
import { useCall, useCurrentPort, useDecide } from '../api/hooks'
import { ApiError } from '../api/client'
import type { CallDetail, Option } from '../api/types'
import { RiskTag } from '../components/bits'
import { EtaChart } from '../components/EtaChart'
import { duration, signed, usePortTime } from '../lib/format'
import { useSession } from '../lib/session'

const REASONS = ['Berth reserved for another call', 'Navigational or tidal constraint', 'Cargo or equipment not compatible', 'Other']

function Facts({ c }: { c: CallDetail }) {
  const { time } = usePortTime()
  const port = useCurrentPort()
  const thr = port?.eta_threshold_minutes ?? 120
  const pms = port?.features.berth_planner
  const fact = (label: string, value: string, bad = false) => (
    <div className={bad ? 'bad' : ''}><dt>{label}</dt><dd>{value}</dd></div>
  )
  return (
    <dl className="pc-facts" data-tour="facts">
      {fact('Declared ETA', time(c.declared_eta))}
      {fact(c.status === 'expected' ? 'Predicted ETA' : 'Actual arrival', time(c.predicted_eta) + (c.confidence_min ? ` ±${c.confidence_min}m` : ''), Math.abs(c.delta_min) >= thr)}
      {fact('Difference', c.status === 'expected' ? signed(c.delta_min) : '–')}
      {pms ? fact('Berth', c.berth ?? 'Not set') : fact('Distance to go', c.distance_nm != null ? `${c.distance_nm.toFixed(1)} nm` : '–')}
      {pms ? fact('Berth ready', time(c.berth_ready), c.conflict) : fact('Status', c.status)}
      {pms ? fact('Expected wait', duration(c.wait_min), c.wait_min >= 120) : fact('Agent', c.agent)}
    </dl>
  )
}

function Clearance({ c }: { c: CallDetail }) {
  const idx = (v: string) => (v === 'approved' ? 'complete' : v === 'not_filed' ? 'incomplete' : 'current')
  const steps = [
    { label: 'SCN', state: idx(c.clearance.scn), note: 'Port Authority' },
    { label: 'PAN', state: idx(c.clearance.pan), note: c.clearance.pan === 'port_approved' ? 'With Customs' : 'Port Authority, then Customs' },
    { label: 'Arrival (AC)', state: idx(c.clearance.ac === 'submitted' ? 'submitted' : c.clearance.ac), note: c.clearance.ac === 'submitted' ? 'Submitted' : 'Not filed' },
    { label: 'Departure (DC)', state: idx(c.clearance.dc), note: c.clearance.dc === 'not_filed' ? 'Not filed' : c.clearance.dc },
  ]
  return (
    <section className="pc-panel">
      <div className="pc-panel__head"><h2>Clearance status</h2><span>Read from MSW/PCS</span></div>
      <div className="pc-panel__body">
        <ProgressIndicator spaceEqually>
          {steps.map((s) => (
            <ProgressStep key={s.label} label={s.label} secondaryLabel={s.note} complete={s.state === 'complete'} current={s.state === 'current'} />
          ))}
        </ProgressIndicator>
      </div>
    </section>
  )
}

function Timeline({ c }: { c: CallDetail }) {
  return (
    <section className="pc-panel">
      <div className="pc-panel__head"><h2>Timeline</h2><span>MSW/PCS, AIS, PMS, TOS</span></div>
      <div className="pc-panel__body">
        <ProgressIndicator vertical>
          {c.timeline.map((t) => (
            <ProgressStep key={t.label} label={t.label} secondaryLabel={t.detail}
              complete={t.state === 'done'} current={t.state === 'pending'} invalid={t.state === 'blocked'} />
          ))}
        </ProgressIndicator>
      </div>
    </section>
  )
}

function Options({ c }: { c: CallDetail }) {
  const { role } = useSession()
  const { time } = usePortTime()
  const decide = useDecide(c.id)
  const [accepting, setAccepting] = useState<Option | null>(null)
  const [rejecting, setRejecting] = useState<Option | null>(null)
  const [reason, setReason] = useState(REASONS[0])
  const [note, setNote] = useState('')
  const [done, setDone] = useState<string | null>(null)
  const pa = role === 'port_authority'
  const error = decide.error instanceof ApiError ? decide.error.message : decide.error ? 'Something went wrong. Try again.' : null

  if (c.options.length === 0) {
    return (
      <section className="pc-panel" data-tour="options">
        <div className="pc-panel__head"><h2>Recommended options</h2></div>
        <div className="pc-panel__body">
          {c.decision?.accepted
            ? <InlineNotification kind="success" lowContrast hideCloseButton title="Plan confirmed" subtitle={`${c.decision.title}. Decided by ${c.decision.decided_by} at ${time(c.decision.decided_at)}.`} />
            : <p className="pc-sub">No action needed. Options appear if the call develops a conflict or a material delay.</p>}
        </div>
      </section>
    )
  }

  return (
    <section className="pc-panel" aria-labelledby="opt-h" data-tour="options">
      <div className="pc-panel__head"><h2 id="opt-h">Recommended options</h2><span>The Port Authority decides</span></div>
      <div className="pc-panel__body pc-stack" style={{ paddingBottom: '1rem', gap: '0.75rem' }}>
        {!pa && <InlineNotification kind="info" lowContrast hideCloseButton title="View only." subtitle="Only a Port Authority user can accept or reject an option." />}
        {c.decision && !c.decision.accepted && (
          <InlineNotification kind="warning" lowContrast hideCloseButton title="Last recommendation rejected" subtitle={c.decision.reason ?? ''} />
        )}
        {error && <InlineNotification kind="error" lowContrast title="Not saved." subtitle={error} onCloseButtonClick={() => decide.reset()} />}
        {c.options.map((o, i) => (
          <article key={o.key} className={`pc-option ${o.recommended ? 'pc-option--rec' : ''}`}>
            <h3>{String.fromCharCode(65 + i)}. {o.title}{o.recommended && <Tag type="green" size="sm">Recommended</Tag>}</h3>
            <p>{o.detail}</p>
            <div className="pc-option__meta">
              <Tag type="outline" size="sm">{o.wait_min ? `Expected wait ${duration(o.wait_min)}` : 'No wait'}</Tag>
              {o.checks.map((ch) => <Tag key={ch} type="cool-gray" size="sm">{ch} checked</Tag>)}
            </div>
            <div className="pc-option__actions">
              <Button size="sm" kind={o.recommended ? 'primary' : 'tertiary'} disabled={!pa} onClick={() => setAccepting(o)}>Accept</Button>
              <Button size="sm" kind="ghost" disabled={!pa} onClick={() => { setRejecting(o); setReason(REASONS[0]); setNote('') }}>Reject</Button>
            </div>
          </article>
        ))}
      </div>

      <Modal open={!!accepting} modalHeading={accepting?.title} modalLabel={c.vessel} primaryButtonText="Accept and notify"
        secondaryButtonText="Cancel" onRequestClose={() => setAccepting(null)}
        primaryButtonDisabled={decide.isPending}
        onRequestSubmit={() => accepting && decide.mutate({ option_key: accepting.key, accept: true }, {
          onSuccess: () => { setDone(`${accepting.title} accepted. Agent, marine and terminal notified.`); setAccepting(null) },
          onError: () => setAccepting(null),
        })}>
        <p>The plan is shared with the shipping agent, the Marine Department and the terminal as an alert.
          {accepting?.start && ` Berth ${accepting.berth} from ${time(accepting.start)}.`} The berth is still confirmed in the port's own system.</p>
      </Modal>

      <Modal open={!!rejecting} modalHeading="Reject this option" modalLabel={rejecting?.title} primaryButtonText="Reject option" danger
        secondaryButtonText="Cancel" onRequestClose={() => setRejecting(null)}
        primaryButtonDisabled={decide.isPending || (reason === 'Other' && !note.trim())}
        onRequestSubmit={() => rejecting && decide.mutate({ option_key: rejecting.key, accept: false, reason: reason === 'Other' ? note.trim() : note.trim() ? `${reason}: ${note.trim()}` : reason }, {
          onSuccess: () => { setDone('Recommendation rejected. The reason is recorded.'); setRejecting(null) },
          onError: () => setRejecting(null),
        })}>
        <RadioButtonGroup legendText="Reason" name="reason" orientation="vertical" valueSelected={reason} onChange={(v) => setReason(String(v))}>
          {REASONS.map((r) => <RadioButton key={r} id={`r-${r}`} labelText={r} value={r} />)}
        </RadioButtonGroup>
        <TextArea id="reject-note" labelText={reason === 'Other' ? 'Describe the reason' : 'Note (optional)'} rows={3} value={note} onChange={(e) => setNote(e.target.value)} style={{ marginTop: '1rem' }} />
      </Modal>

      {done && (
        <div style={{ position: 'fixed', right: '1rem', bottom: '1rem', zIndex: 9000 }}>
          <ToastNotification kind="success" title="Saved" subtitle={done} timeout={5000} onClose={() => { setDone(null); return true }} />
        </div>
      )}
    </section>
  )
}

export default function CallDetailPage() {
  const id = Number(useParams().id)
  const call = useCall(id)
  const c = call.data

  return (
    <div className="pc-page">
      <Breadcrumb noTrailingSlash>
        <BreadcrumbItem><Link to="/tower">Control Tower</Link></BreadcrumbItem>
        <BreadcrumbItem isCurrentPage>{c?.vessel ?? 'Port call'}</BreadcrumbItem>
      </Breadcrumb>

      {call.isError && (
        <InlineNotification kind="error" lowContrast hideCloseButton title="This call is not available."
          subtitle={call.error instanceof ApiError ? call.error.message : 'Reload the page.'} />
      )}
      {call.isLoading && <SkeletonText heading paragraph lineCount={6} />}

      {c && (
        <>
          <div className="pc-page__header">
            <div>
              <h1>{c.vessel} <RiskTag risk={c.risk} size="md" /></h1>
              <p>SCN {c.scn} · IMO {c.imo ?? '–'} · {c.ship_type} · {c.loa_m} m LOA, {c.draught_m} m draught · {c.agent}</p>
            </div>
          </div>
          <Facts c={c} />
          <div className="pc-detail">
            <div>
              <InlineNotification
                kind={c.risk === 'high' ? 'error' : c.risk === 'medium' ? 'warning' : 'success'}
                lowContrast hideCloseButton title="Why this call is flagged"
                subtitle={c.reason + (c.cause_note ? `. ${c.cause_note}.` : '.')} style={{ maxWidth: 'none' }} />
              <section className="pc-panel">
                <div className="pc-panel__head"><h2>Predicted ETA over time</h2><span>Shaded band is the confidence window</span></div>
                <div className="pc-panel__body"><EtaChart call={c} /></div>
              </section>
              <Clearance c={c} />
            </div>
            <div>
              <Options c={c} />
              <Timeline c={c} />
            </div>
          </div>
        </>
      )}
    </div>
  )
}
