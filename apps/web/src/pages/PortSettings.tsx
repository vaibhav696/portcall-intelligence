import { useEffect, useState } from 'react'
import {
  Button, InlineNotification, Select, SelectItem, Slider, Table, TableBody, TableCell, TableHead, TableHeader, TableRow, Tag, TextInput, Toggle,
} from '@carbon/react'
import { Add, TrashCan } from '@carbon/icons-react'
import {
  useAddContact, useContacts, useCurrentPort, useDeleteContact, useSetIntegration, useSetReadinessItems, useSetThreshold,
} from '../api/hooks'
import { ApiError } from '../api/client'
import type { Contact, Port, ReadinessItem, Role } from '../api/types'
import { ROLES, useSession } from '../lib/session'

/** Each kind of information, how a port without systems gets it, and the connector that automates it. */
const SOURCES: { system: string; what: string; manual: string; connected: string; connector: string }[] = [
  { system: 'msw', what: 'Port calls and arrival notices', connector: 'Maritime Single Window',
    manual: 'Entered by port control or the agent from a phone call, email, radio or WhatsApp message.',
    connected: 'Synced from the Single Window, and screens use its terms (SCN, PAN, AC, DC). Manual entry still works.' },
  { system: 'ais', what: 'Vessel positions and ETA', connector: 'AIS feed',
    manual: 'The ETA is what the agent or master last reported. Arrival is logged from the radio call.',
    connected: 'Live positions, a predicted ETA for every ship and early warning when it drifts from the reported ETA.' },
  { system: 'pms', what: 'Berth plan', connector: 'Port management system',
    manual: 'Typed in or imported from Excel by the Port Authority, or set by accepting a recommended option.',
    connected: 'Read from the port management system as it changes.' },
  { system: 'tos', what: 'Cargo finish times', connector: 'Terminal operating system',
    manual: 'Reported by the terminal by phone or logged in the app.',
    connected: 'Read from the terminal operating system as cargo work progresses.' },
  { system: 'marine', what: 'Pilots and tugs', connector: 'Marine services system',
    manual: 'Booked by phone and ticked on the readiness checklist.',
    connected: 'Pilot and tug availability is checked in every option.' },
  { system: 'weather', what: 'Weather and tide', connector: 'Weather provider',
    manual: 'Not used.',
    connected: 'Marine conditions that limit arrival and movement.' },
]

const LEVEL_TEXT = [
  'Arrival notices, radio calls and AIS give everyone the same picture. Register the berths to plan them here.',
  'Calls are entered by hand and the berth plan is typed in or imported. Conflicts, options and the what-if simulator all work.',
  'The berth plan and cargo finish times come from the port’s own systems. Everything else still works by hand.',
  'Calls and approvals also come from the Single Window, and screens use its terms.',
]
const LEVELS = ['Logbook', 'Planned', 'Connected', 'Single Window']

function Level({ port }: { port: Port }) {
  return (
    <section className="pc-level" aria-label="Where this port is">
      <ol>{LEVELS.map((l, i) => <li key={l} className={i === port.level ? 'on' : ''}>{i}. {l}</li>)}</ol>
      <p><strong>{port.level_name}.</strong> {LEVEL_TEXT[port.level]}</p>
    </section>
  )
}

function ReadinessEditor({ port, pa }: { port: Port; pa: boolean }) {
  const save = useSetReadinessItems()
  const [items, setItems] = useState<ReadinessItem[]>(port.readiness_items)
  useEffect(() => setItems(port.readiness_items), [port.readiness_items])
  const dirty = JSON.stringify(items) !== JSON.stringify(port.readiness_items)
  const set = (i: number, patch: Partial<ReadinessItem>) => setItems(items.map((x, j) => (j === i ? { ...x, ...patch } : x)))
  return (
    <section className="pc-panel" aria-labelledby="ready-h">
      <div className="pc-panel__head"><h2 id="ready-h">Readiness checklist</h2><span>What has to happen before a ship berths and leaves</span></div>
      <div className="pc-panel__body pc-stack">
        <p className="pc-sub">Every call shows this list. Each item has an owner who ticks it. The Single Window term is only shown at ports connected to one.</p>
        {save.isError && <InlineNotification kind="error" lowContrast title="Not saved." subtitle={save.error instanceof ApiError ? save.error.message : ''} onCloseButtonClick={() => save.reset()} />}
        <div className="pc-editlist">
          {items.map((it, i) => (
            <div key={it.key || i}>
              <TextInput id={`ri-${i}`} labelText={i === 0 ? 'Item' : ''} hideLabel={i > 0} value={it.label} maxLength={80} disabled={!pa} onChange={(e) => set(i, { label: e.target.value })} />
              <Select id={`ro-${i}`} labelText={i === 0 ? 'Ticked by' : ''} hideLabel={i > 0} value={it.owner} disabled={!pa} onChange={(e) => set(i, { owner: e.target.value as Role })}>
                {ROLES.map((r) => <SelectItem key={r.id} value={r.id} text={r.label} />)}
              </Select>
              <TextInput id={`rm-${i}`} labelText={i === 0 ? 'Single Window term' : ''} hideLabel={i > 0} value={it.msw_term ?? ''} maxLength={20} disabled={!pa} placeholder="–"
                onChange={(e) => set(i, { msw_term: e.target.value || null })} />
              <Button kind="ghost" size="md" hasIconOnly renderIcon={TrashCan} iconDescription="Remove item" disabled={!pa || items.length <= 1}
                onClick={() => setItems(items.filter((_, j) => j !== i))} />
            </div>
          ))}
        </div>
        {pa && (
          <div className="pc-actions">
            <Button kind="ghost" size="sm" renderIcon={Add} disabled={items.length >= 12}
              onClick={() => setItems([...items, { key: '', label: '', owner: 'port_authority', msw_term: null }])}>Add an item</Button>
            <span style={{ flex: 1 }} />
            <Button kind="secondary" size="sm" disabled={!dirty} onClick={() => setItems(port.readiness_items)}>Undo changes</Button>
            <Button size="sm" disabled={!dirty || save.isPending || items.some((x) => !x.label.trim())} onClick={() => save.mutate(items)}>Save checklist</Button>
          </div>
        )}
      </div>
    </section>
  )
}

const CHANNELS: { id: Contact['channel']; label: string }[] = [{ id: 'email', label: 'Email' }, { id: 'sms', label: 'SMS' }, { id: 'whatsapp', label: 'WhatsApp' }]

function Contacts({ pa }: { pa: boolean }) {
  const contacts = useContacts(pa)
  const add = useAddContact()
  const del = useDeleteContact()
  const blank = { name: '', organisation: '', role: 'shipping_agent' as Role, channel: 'email' as Contact['channel'], address: '' }
  const [f, setF] = useState(blank)
  if (!pa) return null
  return (
    <section className="pc-panel" aria-labelledby="contacts-h">
      <div className="pc-panel__head"><h2 id="contacts-h">People outside the app</h2><span>They get alerts by email, SMS or WhatsApp, with a link to the call</span></div>
      <div className="pc-panel__body pc-stack">
        <p className="pc-sub">For agents, pilots, tug masters and terminal staff who will not sign in. An agency contact only hears about its own ships.</p>
        {(add.isError || del.isError) && <InlineNotification kind="error" lowContrast title="Not saved." subtitle={(add.error ?? del.error) instanceof ApiError ? (add.error ?? del.error)!.message : ''} onCloseButtonClick={() => { add.reset(); del.reset() }} />}
        <Table size="sm" aria-label="Contacts">
          <TableHead><TableRow><TableHeader>Name</TableHeader><TableHeader>Organisation</TableHeader><TableHeader>Role</TableHeader><TableHeader>Sent by</TableHeader><TableHeader /></TableRow></TableHead>
          <TableBody>
            {(contacts.data ?? []).length === 0 && <TableRow><TableCell colSpan={5}>No contacts yet.</TableCell></TableRow>}
            {(contacts.data ?? []).map((c) => (
              <TableRow key={c.id}>
                <TableCell>{c.name}</TableCell>
                <TableCell>{c.organisation}</TableCell>
                <TableCell>{ROLES.find((r) => r.id === c.role)?.label}</TableCell>
                <TableCell>{CHANNELS.find((x) => x.id === c.channel)?.label} · {c.address}</TableCell>
                <TableCell style={{ textAlign: 'right' }}>
                  <Button kind="ghost" size="sm" hasIconOnly renderIcon={TrashCan} iconDescription={`Remove ${c.name}`} disabled={del.isPending} onClick={() => del.mutate(c.id)} />
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
        <div className="pc-form-grid">
          <TextInput id="ct-name" labelText="Name" value={f.name} maxLength={80} onChange={(e) => setF({ ...f, name: e.target.value })} />
          <TextInput id="ct-org" labelText="Organisation" value={f.organisation} maxLength={120} onChange={(e) => setF({ ...f, organisation: e.target.value })}
            helperText={f.role === 'shipping_agent' ? 'Must match the agent name on the calls.' : undefined} />
          <Select id="ct-role" labelText="Role" value={f.role} onChange={(e) => setF({ ...f, role: e.target.value as Role })}>
            {ROLES.map((r) => <SelectItem key={r.id} value={r.id} text={r.label} />)}
          </Select>
          <Select id="ct-ch" labelText="Send by" value={f.channel} onChange={(e) => setF({ ...f, channel: e.target.value as Contact['channel'] })}>
            {CHANNELS.map((c) => <SelectItem key={c.id} value={c.id} text={c.label} />)}
          </Select>
          <TextInput id="ct-addr" className="span-2" labelText={f.channel === 'email' ? 'Email address' : 'Mobile number with country code'} value={f.address} maxLength={120}
            onChange={(e) => setF({ ...f, address: e.target.value })} />
        </div>
        <div><Button size="sm" renderIcon={Add} disabled={add.isPending || !f.name.trim() || !f.organisation.trim() || !f.address.trim()}
          onClick={() => add.mutate(f, { onSuccess: () => setF(blank) })}>Add contact</Button></div>
      </div>
    </section>
  )
}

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
          <p>{port.name} · works from day one with phone calls and spreadsheets; connect systems as the port has them</p>
        </div>
      </div>
      {!pa && <InlineNotification kind="info" lowContrast hideCloseButton title="View only." subtitle="Port Authority users can change settings." />}
      {(setIntegration.isError || setThreshold.isError) && (
        <InlineNotification kind="error" lowContrast title="Not saved." subtitle={String((setIntegration.error ?? setThreshold.error)?.message)} />
      )}

      <Level port={port} />

      <section aria-labelledby="src-h" data-tour="integrations">
        <h2 id="src-h" className="cds--type-heading-03" style={{ marginBottom: '1rem' }}>Where information comes from</h2>
        <div className="pc-sources">
          {SOURCES.map((s) => {
            const on = enabled(s.system)
            return (
              <div key={s.system}>
                <div><h3>{s.what}</h3><Tag type={on ? 'teal' : 'purple'} size="sm">{on ? s.connector : s.system === 'weather' ? 'Off' : 'By hand'}</Tag></div>
                <p>{on ? s.connected : s.manual}</p>
                <Toggle id={`int-${s.system}`} size="sm" labelText={`${s.connector} connected`} hideLabel labelA="Not connected" labelB="Connected"
                  toggled={on} disabled={!pa || setIntegration.isPending} onToggle={(v) => setIntegration.mutate({ system: s.system, enabled: v })} />
              </div>
            )
          })}
        </div>
      </section>

      <ReadinessEditor port={port} pa={pa} />
      <Contacts pa={pa} />

      <section aria-labelledby="rule-h" className="pc-panel" style={{ padding: '1rem', maxWidth: '40rem' }}>
        <h2 id="rule-h" className="cds--type-heading-03" style={{ margin: '0 0 0.5rem' }}>Alert rules</h2>
        <p className="pc-sub" style={{ marginBottom: '1rem' }}>When AIS predicts an arrival this far from the reported ETA, the call turns high risk and the agent, Port Authority and Marine Department are told.</p>
        <Slider id="thr" labelText="ETA change threshold (minutes)" min={30} max={480} step={30} value={thr} disabled={!pa}
          onChange={({ value }) => setThr(value)} />
        <Button size="sm" style={{ marginTop: '1rem' }} disabled={!pa || thr === port.eta_threshold_minutes || setThreshold.isPending}
          onClick={() => setThreshold.mutate(thr)}>Save threshold</Button>
      </section>
    </div>
  )
}
