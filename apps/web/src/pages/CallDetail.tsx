import { useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import {
  Breadcrumb,
  BreadcrumbItem,
  Button,
  Checkbox,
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
import { Add, Edit, Link as LinkIcon } from '@carbon/icons-react'
import { useCall, useCurrentPort, useDecide, useSetReady } from '../api/hooks'
import { ApiError } from '../api/client'
import type { CallDetail, Option } from '../api/types'
import { RiskTag } from '../components/bits'
import { AssignBerthModal, LogUpdateModal } from '../components/CallForms'
import { EtaChart } from '../components/EtaChart'
import { CHANNEL_LABEL, SOURCE_LABEL, duration, signed, usePortTime } from '../lib/format'
import { ROLES, useSession } from '../lib/session'

const REASONS = ['Berth reserved for another call', 'Navigational or tidal constraint', 'Cargo or equipment not compatible', 'Other']

function Facts({ c }: { c: CallDetail }) {
  const { time } = usePortTime()
  const port = useCurrentPort()
  const thr = port?.eta_threshold_minutes ?? 120
  const planning = port?.features.berth_planner
  const etaLabel = c.status !== 'expected' ? 'Actual arrival' : c.eta_source === 'ais' ? 'Predicted ETA (AIS)' : 'Expected ETA'
  const fact = (label: string, value: string, bad = false) => (
    <div className={bad ? 'bad' : ''}><dt>{label}</dt><dd>{value}</dd></div>
  )
  return (
    <dl className="pc-facts" data-tour="facts">
      {fact('Reported ETA', time(c.reported_eta))}
      {fact(etaLabel, time(c.predicted_eta) + (c.confidence_min ? ` ±${c.confidence_min}m` : ''), Math.abs(c.delta_min) >= thr)}
      {fact('Difference', c.status === 'expected' && c.eta_source === 'ais' ? signed(c.delta_min) : '–')}
      {planning ? fact('Berth', c.berth ?? 'Not planned', !c.berth && c.status !== 'alongside') : fact('Distance to go', c.distance_nm != null ? `${c.distance_nm.toFixed(1)} nm` : '–')}
      {planning ? fact('Berth ready', time(c.berth_ready), c.conflict) : fact('Status', c.status)}
      {planning ? fact('Expected wait', duration(c.wait_min), c.wait_min >= 120) : fact('Agent', c.agent)}
    </dl>
  )
}

function Readiness({ c }: { c: CallDetail }) {
  const { role } = useSession()
  const port = useCurrentPort()
  const { time } = usePortTime()
  const set = useSetReady(c.id)
  const msw = port?.features.msw_terms
  return (
    <section className="pc-panel">
      <div className="pc-panel__head"><h2>Readiness</h2><span>{c.readiness.done} of {c.readiness.total} done · {msw ? 'mapped to Single Window steps' : 'this port’s own checklist'}</span></div>
      <div className="pc-panel__body">
        {set.isError && <InlineNotification kind="error" lowContrast title="Not saved." subtitle={set.error instanceof ApiError ? set.error.message : ''} onCloseButtonClick={() => set.reset()} />}
        <ul className="pc-checklist">
          {c.readiness_items.map((i) => {
            const mine = role === 'port_authority' || role === i.owner
            return (
              <li key={i.key}>
                <Checkbox id={`ready-${i.key}`} checked={i.done} disabled={!mine || set.isPending}
                  labelText={<>{i.label}{msw && i.msw_term ? <Tag type="cool-gray" size="sm">{i.msw_term}</Tag> : null}</>}
                  helperText={mine ? undefined : `${ROLES.find((r) => r.id === i.owner)?.label} ticks this`}
                  onChange={(_, { checked }) => set.mutate({ key: i.key, done: checked })} />
                <span className="pc-checklist__meta">{i.done ? <>{i.done_by}<br />{time(i.done_at)}</> : 'Open'}</span>
              </li>
            )
          })}
        </ul>
      </div>
    </section>
  )
}

function Activity({ c, onLog }: { c: CallDetail; onLog: () => void }) {
  const { dayTime, time } = usePortTime()
  const today = (iso: string) => new Date(iso).toDateString() === new Date(c.reported_eta).toDateString()
  return (
    <section className="pc-panel" data-tour="activity">
      <div className="pc-panel__head">
        <h2>Activity</h2>
        <Button kind="ghost" size="sm" renderIcon={Add} onClick={onLog}>Log an update</Button>
      </div>
      <div className="pc-panel__body">
        {c.updates.length === 0 ? <p className="pc-sub">Nothing logged yet. Log what the agent, master or pilot tells you by phone or radio.</p> : (
          <ul className="pc-activity">
            {c.updates.slice(0, 12).map((u) => (
              <li key={u.id}>
                <time dateTime={u.at}>{today(u.at) ? time(u.at) : dayTime(u.at)}</time>
                <div>
                  <p>{u.text}</p>
                  <span className="pc-activity__by">{u.channel !== 'system' && <Tag size="sm" type="outline">{CHANNEL_LABEL[u.channel]}</Tag>}Logged by {u.by}</span>
                </div>
              </li>
            ))}
          </ul>
        )}
      </div>
    </section>
  )
}

function Timeline({ c }: { c: CallDetail }) {
  return (
    <section className="pc-panel">
      <div className="pc-panel__head"><h2>Timeline</h2><span>From reports, AIS and the berth plan</span></div>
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
            : <p className="pc-sub">No action needed. Options appear when a call has no berth yet, a conflict or a material delay.</p>}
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
          {accepting?.start && ` Berth ${accepting.berth} from ${time(accepting.start)}.`} People outside the app get it by email, SMS or WhatsApp with a link to this call.</p>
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
  const port = useCurrentPort()
  const { role } = useSession()
  const navigate = useNavigate()
  const [logging, setLogging] = useState(false)
  const [planning, setPlanning] = useState(false)
  const [copied, setCopied] = useState(false)
  const share = c ? `${window.location.origin}${import.meta.env.BASE_URL}#/share/${c.share_token}` : ''
  const canPlan = role === 'port_authority' && !!port?.features.berth_planner && !!c && (c.status === 'expected' || c.status === 'arrived')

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
              <p>{port?.reference_label ?? 'Reference'} {c.reference} · IMO {c.imo ?? '–'} · {c.ship_type} · {c.loa_m} m LOA, {c.draught_m} m draught · {c.agent} · {SOURCE_LABEL[c.source]}</p>
            </div>
            <div className="pc-actions">
              <Button kind="primary" size="md" renderIcon={Add} onClick={() => setLogging(true)}>Log an update</Button>
              {canPlan && <Button kind="tertiary" size="md" renderIcon={Edit} onClick={() => setPlanning(true)}>{c.berth ? 'Change berth' : 'Plan a berth'}</Button>}
              <Button kind="ghost" size="md" renderIcon={LinkIcon} onClick={async () => { try { await navigator.clipboard.writeText(share) } catch { window.prompt('Copy this link', share) } setCopied(true) }}>
                Copy share link
              </Button>
            </div>
          </div>
          {copied && (
            <div style={{ position: 'fixed', right: '1rem', bottom: '1rem', zIndex: 9000 }}>
              <ToastNotification kind="info" title="Link copied" subtitle="Anyone with the link sees this call’s ETA and berth, without signing in." timeout={5000} onClose={() => { setCopied(false); return true }} />
            </div>
          )}
          <LogUpdateModal key={`log-${logging}`} call={c} open={logging} onClose={() => setLogging(false)} onDeparted={() => navigate('/tower')} />
          {canPlan && <AssignBerthModal key={`plan-${planning}`} call={c} open={planning} onClose={() => setPlanning(false)} />}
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
              <Activity c={c} onLog={() => setLogging(true)} />
            </div>
            <div>
              <Options c={c} />
              <Readiness c={c} />
              <Timeline c={c} />
            </div>
          </div>
        </>
      )}
    </div>
  )
}
