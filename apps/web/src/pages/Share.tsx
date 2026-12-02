import { useParams } from 'react-router-dom'
import { InlineNotification, SkeletonText, Tag, Theme } from '@carbon/react'
import { useShared } from '../api/hooks'
import { ApiError } from '../api/client'
import { Mark } from '../components/Mark'
import { duration } from '../lib/format'

const STATUS = { expected: 'On the way', arrived: 'At anchor', alongside: 'Alongside', departed: 'Left' } as const

/** What an agent, pilot or tug master sees from the link in an SMS or email: no sign-in, only the facts they need. */
export default function Share() {
  const token = useParams().token ?? ''
  const q = useShared(token)
  const c = q.data
  const t = (iso: string | null) => (iso ? new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Muscat', day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(new Date(iso)) : '–')
  return (
    <Theme theme="g10" style={{ minHeight: '100vh', background: 'var(--cds-background)' }}>
      <main className="pc-share" id="main-content">
        <span className="pc-mark"><Mark size={22} /> PortCall Intelligence</span>
        {q.isLoading && <SkeletonText heading paragraph lineCount={5} />}
        {q.isError && <InlineNotification kind="info" lowContrast hideCloseButton title="This link is no longer active." subtitle={q.error instanceof ApiError ? q.error.message : ''} />}
        {c && (
          <>
            <h1>{c.vessel}</h1>
            <p className="pc-sub">{c.ship_type} · {c.port} · {c.reference_label} {c.reference}</p>
            <dl>
              <dt>Status</dt><dd><Tag type={c.status === 'alongside' ? 'green' : 'blue'} size="sm">{STATUS[c.status]}</Tag></dd>
              <dt>Reported ETA</dt><dd>{t(c.reported_eta)}</dd>
              <dt>{c.status === 'expected' ? (c.eta_source === 'ais' ? 'Predicted from AIS' : 'Expected') : 'Arrived'}</dt><dd>{t(c.predicted_eta)}</dd>
              <dt>Berth</dt><dd>{c.berth ? `Berth ${c.berth} from ${t(c.berth_start)}` : 'Not planned yet'}</dd>
              {c.wait_min > 0 && <><dt>Expected wait</dt><dd>{duration(c.wait_min)}</dd></>}
            </dl>
            <p className="pc-sub">As of {t(c.as_of)} port time. This page updates by itself. Questions: call port control.</p>
          </>
        )}
      </main>
    </Theme>
  )
}
