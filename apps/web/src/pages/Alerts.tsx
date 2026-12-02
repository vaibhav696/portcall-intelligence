import { useState } from 'react'
import { Link } from 'react-router-dom'
import {
  Button,
  ContentSwitcher,
  DataTable,
  DataTableSkeleton,
  Switch,
  Table,
  TableBody,
  TableCell,
  TableContainer,
  TableHead,
  TableHeader,
  TableRow,
  TableToolbar,
  TableToolbarContent,
  Tag,
} from '@carbon/react'
import { useAck, useAlerts, useCurrentPort, useOutbox } from '../api/hooks'
import type { OutboxMessage } from '../api/types'
import { usePortTime } from '../lib/format'
import { ROLES, useSession } from '../lib/session'

const SENT_BY = { email: 'Email', sms: 'SMS', whatsapp: 'WhatsApp' } as const

function Outbox({ list }: { list: OutboxMessage[] }) {
  const { time } = usePortTime()
  return (
    <TableContainer title="Sent outside the app" description="Messages to agents, pilots and terminal staff who do not sign in. Each has a link to the call. In this demo nothing is actually sent.">
      <Table size="lg" aria-label="Sent messages">
        <TableHead><TableRow><TableHeader>Time</TableHeader><TableHeader>To</TableHeader><TableHeader>Message</TableHeader><TableHeader /></TableRow></TableHead>
        <TableBody>
          {list.length === 0 && <TableRow><TableCell colSpan={4}>Nothing sent yet. Add contacts in Port Settings.</TableCell></TableRow>}
          {list.slice(0, 100).map((m) => (
            <TableRow key={m.id}>
              <TableCell><span className="pc-num">{time(m.at)}</span></TableCell>
              <TableCell><strong>{m.name}, {m.organisation}</strong><span className="pc-sub">{SENT_BY[m.channel]} · {m.to}</span></TableCell>
              <TableCell><strong>{m.subject}</strong><span className="pc-sub">{m.body}</span></TableCell>
              <TableCell style={{ whiteSpace: 'nowrap', textAlign: 'right' }}>{m.call_id && <Button kind="ghost" size="sm" as={Link} to={`/calls/${m.call_id}`}>Open call</Button>}</TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </TableContainer>
  )
}

const SEV = { critical: { label: 'Critical', type: 'red' }, warning: { label: 'Warning', type: 'warm-gray' }, info: { label: 'Info', type: 'blue' } } as const

export default function Alerts() {
  const alerts = useAlerts()
  const ack = useAck()
  const port = useCurrentPort()
  const { role } = useSession()
  const { time } = usePortTime()
  const [show, setShow] = useState<'open' | 'all' | 'sent'>('open')
  const pa = role === 'port_authority'
  const outbox = useOutbox(pa && show === 'sent')
  const list = (alerts.data ?? []).filter((a) => show === 'all' || !a.acknowledged)
  const byId = new Map(list.map((a) => [String(a.id), a]))
  const headers = [
    { key: 'time', header: 'Time' },
    { key: 'severity', header: 'Severity' },
    { key: 'alert', header: 'Alert' },
    { key: 'actions', header: '' },
  ]

  return (
    <div className="pc-page">
      <div className="pc-page__header">
        <div>
          <h1>Alerts</h1>
          <p>{port?.name} · for {ROLES.find((r) => r.id === role)?.label}. People without an account get them by email, SMS or WhatsApp.</p>
        </div>
      </div>
      {show === 'sent' && (
        <>
          <ContentSwitcher size="md" selectedIndex={2} onChange={({ name }) => setShow(name as 'open' | 'all' | 'sent')} style={{ maxWidth: '30rem', marginBottom: '1rem' }}>
            <Switch name="open" text="To acknowledge" />
            <Switch name="all" text="All" />
            <Switch name="sent" text="Sent outside" />
          </ContentSwitcher>
          <Outbox list={outbox.data ?? []} />
        </>
      )}
      {show !== 'sent' && (alerts.isLoading ? <DataTableSkeleton headers={headers} rowCount={5} /> : (
        <DataTable rows={list.map((a) => ({ id: String(a.id) }))} headers={headers}>
          {({ rows, headers: hs, getHeaderProps, getTableProps, getTableContainerProps }) => (
            <TableContainer title="Alerts" description="Newest first." {...getTableContainerProps()} data-tour="alerts">
              <TableToolbar aria-label="Alert filters">
                <TableToolbarContent>
                  <ContentSwitcher size="md" selectedIndex={show === 'open' ? 0 : 1} onChange={({ name }) => setShow(name as 'open' | 'all' | 'sent')} style={{ maxWidth: pa ? '30rem' : '20rem' }}>
                    <Switch name="open" text="To acknowledge" />
                    <Switch name="all" text="All" />
                    {pa ? <Switch name="sent" text="Sent outside" /> : <></>}
                  </ContentSwitcher>
                </TableToolbarContent>
              </TableToolbar>
              <Table {...getTableProps()} size="lg">
                <TableHead>
                  <TableRow>{hs.map((h) => <TableHeader {...getHeaderProps({ header: h })} key={h.key}>{h.header}</TableHeader>)}</TableRow>
                </TableHead>
                <TableBody>
                  {rows.length === 0 && <TableRow><TableCell colSpan={4}>Nothing to acknowledge.</TableCell></TableRow>}
                  {rows.map((r) => {
                    const a = byId.get(r.id)!
                    return (
                      <TableRow key={r.id}>
                        <TableCell><span className="pc-num">{time(a.created_at)}</span></TableCell>
                        <TableCell><Tag type={SEV[a.severity].type} size="sm" className={a.severity === 'warning' ? 'pc-risk--medium' : ''}>{SEV[a.severity].label}</Tag></TableCell>
                        <TableCell><strong>{a.title}</strong><span className="pc-sub">{a.body}</span></TableCell>
                        <TableCell style={{ whiteSpace: 'nowrap', textAlign: 'right' }}>
                          {a.call_id && <Button kind="ghost" size="sm" as={Link} to={`/calls/${a.call_id}`}>Open call</Button>}
                          {a.acknowledged
                            ? <Tag type="outline" size="sm">Acknowledged</Tag>
                            : <Button kind="tertiary" size="sm" disabled={ack.isPending} onClick={() => ack.mutate(a.id)}>Acknowledge</Button>}
                        </TableCell>
                      </TableRow>
                    )
                  })}
                </TableBody>
              </Table>
            </TableContainer>
          )}
        </DataTable>
      ))}
    </div>
  )
}
