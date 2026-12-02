import { useState } from 'react'
import { InlineNotification, Modal, NumberInput, RadioButton, RadioButtonGroup, Select, SelectItem, Stack, TextArea, TextInput } from '@carbon/react'
import { useAddCall, useAssignBerth, useCurrentPort, useLogUpdate, useSummary } from '../api/hooks'
import { ApiError } from '../api/client'
import type { CallDetail, Channel, Party, UpdateKind } from '../api/types'
import { CARGO_TYPES, CHANNEL_LABEL, PARTY_LABEL, fromPortInput, toPortInput, usePortTime } from '../lib/format'
import { DEMO_AGENT, useSession } from '../lib/session'

const errorText = (e: unknown) => (e instanceof ApiError ? e.message : e ? 'Something went wrong. Try again.' : null)
const IN_CHANNELS: Channel[] = ['phone', 'vhf', 'email', 'whatsapp', 'in_person']

function DateTimeInput({ id, label, value, onChange, helper }: { id: string; label: string; value: string; onChange: (v: string) => void; helper?: string }) {
  return <TextInput id={id} labelText={label} type="datetime-local" value={value} onChange={(e) => onChange(e.target.value)} helperText={helper} />
}

/** Add a port call by hand: what port control writes down when an agent phones or emails an arrival notice. */
export function AddCallModal({ open, onClose, onAdded }: { open: boolean; onClose: () => void; onAdded: (id: number) => void }) {
  const port = useCurrentPort()
  const { role } = useSession()
  const now = useSummary().data?.now
  const tz = port?.timezone ?? 'Asia/Muscat'
  const add = useAddCall()
  const blank = () => ({
    vessel_name: '', imo: '', ship_type: '', loa_m: 180, draught_m: 10, cargo_type: 'general', agent: '',
    eta: toPortInput(+new Date(now ?? Date.now()) + 6 * 3600_000, tz), ops_hours: 12, reference: '', channel: 'phone' as Channel, note: '',
  })
  const [f, setF] = useState(blank)
  const [touched, setTouched] = useState(false)
  const agentRole = role === 'shipping_agent'
  const missing = !f.vessel_name.trim() || !f.ship_type.trim() || (!agentRole && !f.agent.trim()) || !f.eta
  const close = () => { setF(blank()); setTouched(false); add.reset(); onClose() }

  return (
    <Modal open={open} modalHeading="Add a port call" modalLabel={port?.name} primaryButtonText="Add port call" secondaryButtonText="Cancel"
      onRequestClose={close} primaryButtonDisabled={add.isPending} size="md"
      onRequestSubmit={() => {
        setTouched(true)
        if (missing) return
        add.mutate({
          vessel_name: f.vessel_name.trim(), imo: f.imo.trim() || undefined, ship_type: f.ship_type.trim(), loa_m: f.loa_m, draught_m: f.draught_m,
          cargo_type: f.cargo_type, agent: agentRole ? DEMO_AGENT : f.agent.trim(), reported_eta: fromPortInput(f.eta, tz)!, ops_hours: f.ops_hours,
          reference: f.reference.trim() || undefined, channel: f.channel, note: f.note.trim() || undefined,
        }, { onSuccess: (c) => { close(); onAdded(c.id) } })
      }}>
      <Stack gap={5}>
        <p className="pc-sub">For an arrival notice that came by phone, email, radio or WhatsApp. Everyone who needs it sees it at once.</p>
        {add.isError && <InlineNotification kind="error" lowContrast title="Not added." subtitle={errorText(add.error) ?? ''} hideCloseButton />}
        <div className="pc-form-grid">
          <TextInput id="nc-vessel" labelText="Vessel name" value={f.vessel_name} maxLength={80} onChange={(e) => setF({ ...f, vessel_name: e.target.value })}
            invalid={touched && !f.vessel_name.trim()} invalidText="Enter the vessel name." />
          <TextInput id="nc-imo" labelText="IMO number (optional)" value={f.imo} maxLength={7} onChange={(e) => setF({ ...f, imo: e.target.value.replace(/\D/g, '') })} />
          <TextInput id="nc-type" labelText="Ship type" placeholder="e.g. General cargo" value={f.ship_type} maxLength={60} onChange={(e) => setF({ ...f, ship_type: e.target.value })}
            invalid={touched && !f.ship_type.trim()} invalidText="Enter the ship type." />
          <Select id="nc-cargo" labelText="Cargo" value={f.cargo_type} onChange={(e) => setF({ ...f, cargo_type: e.target.value })}>
            {CARGO_TYPES.map((c) => <SelectItem key={c} value={c} text={c[0].toUpperCase() + c.slice(1)} />)}
          </Select>
          <NumberInput id="nc-loa" label="Length overall (m)" min={20} max={450} step={1} value={f.loa_m} onChange={(_, { value }) => setF({ ...f, loa_m: Number(value) })} />
          <NumberInput id="nc-draught" label="Draught (m)" min={1} max={25} step={0.1} value={f.draught_m} onChange={(_, { value }) => setF({ ...f, draught_m: Number(value) })} />
          <DateTimeInput id="nc-eta" label="ETA at the pilot station" value={f.eta} onChange={(v) => setF({ ...f, eta: v })} helper={`Port time (${tz})`} />
          <NumberInput id="nc-ops" label="Expected time alongside (hours)" min={1} max={96} step={1} value={f.ops_hours} onChange={(_, { value }) => setF({ ...f, ops_hours: Number(value) })} />
          {!agentRole && (
            <TextInput id="nc-agent" labelText="Shipping agent" value={f.agent} maxLength={80} onChange={(e) => setF({ ...f, agent: e.target.value })}
              invalid={touched && !f.agent.trim()} invalidText="Enter the agent." />
          )}
          <Select id="nc-channel" labelText="How the notice came in" value={f.channel} onChange={(e) => setF({ ...f, channel: e.target.value as Channel })}>
            {IN_CHANNELS.map((c) => <SelectItem key={c} value={c} text={CHANNEL_LABEL[c]} />)}
          </Select>
          <TextInput id="nc-ref" labelText={`${port?.reference_label ?? 'Reference'} (optional)`} helperText="Leave empty to number it automatically." value={f.reference} maxLength={30}
            onChange={(e) => setF({ ...f, reference: e.target.value })} />
          <TextArea id="nc-note" className="span-2" labelText="Note (optional)" rows={2} maxCount={500} value={f.note} onChange={(e) => setF({ ...f, note: e.target.value })} />
        </div>
      </Stack>
    </Modal>
  )
}

const KIND_LABEL: Record<UpdateKind, string> = {
  eta: 'New ETA', arrived: 'Arrived at the pilot station', finish: 'Cargo work finish time', departed: 'Left the berth', note: 'Note only',
}
const KINDS_BY_ROLE: Record<string, UpdateKind[]> = {
  port_authority: ['eta', 'arrived', 'finish', 'departed', 'note'],
  marine: ['eta', 'arrived', 'departed', 'note'],
  shipping_agent: ['eta', 'note'],
  terminal_operator: ['finish', 'note'],
}
const DEFAULT_PARTY: Record<UpdateKind, Party> = { eta: 'master', arrived: 'master', finish: 'terminal', departed: 'pilot', note: 'agent' }

/** Log what someone said on the phone or radio, so it is no longer lost and the plan updates. */
export function LogUpdateModal({ call, open, onClose, onDeparted }: { call: CallDetail; open: boolean; onClose: () => void; onDeparted: () => void }) {
  const { role } = useSession()
  const port = useCurrentPort()
  const tz = port?.timezone ?? 'Asia/Muscat'
  const now = useSummary().data?.now
  const log = useLogUpdate(call.id)
  const allowed = (KINDS_BY_ROLE[role] ?? ['note']).filter((k) =>
    k === 'eta' || k === 'arrived' ? call.status === 'expected'
      : k === 'finish' ? !!call.berth || call.status === 'alongside'
        : k === 'departed' ? call.status === 'alongside' || call.status === 'arrived' : true)
  const [kind, setKind] = useState<UpdateKind>(allowed[0] ?? 'note')
  const [channel, setChannel] = useState<Channel>('vhf')
  const [party, setParty] = useState<Party>(DEFAULT_PARTY[allowed[0] ?? 'note'])
  const initial = (k: UpdateKind) => {
    const base = k === 'eta' ? call.predicted_eta : k === 'finish' ? (call.berth_ready ?? now) : null
    return base ? toPortInput(base, tz) : ''
  }
  const [when, setWhen] = useState(() => initial(allowed[0] ?? 'note'))
  const [note, setNote] = useState('')
  const needsTime = kind === 'eta' || kind === 'finish'
  const timeLabel = { eta: 'New ETA at the pilot station', arrived: 'Arrival time (empty = now)', finish: 'Cargo work finishes at', departed: 'Departure time (empty = now)', note: '' }[kind]
  const close = () => { setNote(''); setWhen(''); log.reset(); onClose() }
  const pick = (k: UpdateKind) => {
    setKind(k)
    setParty(DEFAULT_PARTY[k])
    setWhen(initial(k))
  }

  return (
    <Modal open={open} modalHeading="Log an update" modalLabel={call.vessel} primaryButtonText="Save and notify" secondaryButtonText="Cancel"
      onRequestClose={close} primaryButtonDisabled={log.isPending || (needsTime && !when) || (kind === 'note' && !note.trim())}
      onRequestSubmit={() => log.mutate({ kind, channel, party, time: fromPortInput(when, tz) ?? undefined, note: note.trim() || undefined }, {
        onSuccess: (res) => { close(); if ('departed' in res) onDeparted() },
      })}>
      <Stack gap={5}>
        <p className="pc-sub">Write down what you were told. The plan is recalculated and everyone involved is told, including people outside the app.</p>
        {log.isError && <InlineNotification kind="error" lowContrast title="Not saved." subtitle={errorText(log.error) ?? ''} hideCloseButton />}
        <RadioButtonGroup legendText="What changed" name="kind" orientation="vertical" valueSelected={kind} onChange={(v) => pick(v as UpdateKind)}>
          {allowed.map((k) => <RadioButton key={k} id={`k-${k}`} labelText={KIND_LABEL[k]} value={k} />)}
        </RadioButtonGroup>
        <div className="pc-form-grid">
          <Select id="lu-party" labelText="Who said it" value={party} onChange={(e) => setParty(e.target.value as Party)}>
            {(['master', 'agent', 'pilot', 'terminal', 'port_control'] as Party[]).map((p) => <SelectItem key={p} value={p} text={PARTY_LABEL[p]} />)}
          </Select>
          <Select id="lu-channel" labelText="How" value={channel} onChange={(e) => setChannel(e.target.value as Channel)}>
            {IN_CHANNELS.map((c) => <SelectItem key={c} value={c} text={CHANNEL_LABEL[c]} />)}
          </Select>
          {kind !== 'note' && <DateTimeInput id="lu-time" label={timeLabel} value={when} onChange={setWhen} helper={`Port time (${tz})`} />}
          <TextArea id="lu-note" className="span-2" labelText={kind === 'note' ? 'What was said' : 'Note (optional)'} rows={3} maxCount={500} value={note} onChange={(e) => setNote(e.target.value)} />
        </div>
      </Stack>
    </Modal>
  )
}

/** Put a ship on a berth by hand, as the harbour master does at the berthing meeting. */
export function AssignBerthModal({ call, open, onClose }: { call: CallDetail; open: boolean; onClose: () => void }) {
  const port = useCurrentPort()
  const tz = port?.timezone ?? 'Asia/Muscat'
  const { time } = usePortTime()
  const assign = useAssignBerth(call.id)
  const fits = (port?.berths ?? []).map((b) => ({
    ...b, ok: call.loa_m <= b.max_loa_m && call.draught_m <= b.max_draught_m && b.cargo_types.includes(call.cargo_type),
  }))
  const [berth, setBerth] = useState(call.berth ?? fits.find((b) => b.ok)?.code ?? '')
  const [start, setStart] = useState(toPortInput(call.berth_ready ?? new Date(+new Date(call.predicted_eta) + 40 * 60_000).toISOString(), tz))
  const close = () => { assign.reset(); onClose() }
  return (
    <Modal open={open} modalHeading={call.berth ? 'Change the berth plan' : 'Plan a berth'} modalLabel={call.vessel} primaryButtonText="Save plan and notify"
      secondaryButtonText="Cancel" onRequestClose={close} primaryButtonDisabled={assign.isPending || !berth || !start}
      onRequestSubmit={() => assign.mutate({ berth, start: fromPortInput(start, tz)! }, { onSuccess: close })}>
      <Stack gap={5}>
        <p className="pc-sub">{call.loa_m} m long, {call.draught_m} m draught, {call.cargo_type} cargo. Expected at the berth from {time(call.berth_ready ?? call.predicted_eta)}.</p>
        {assign.isError && <InlineNotification kind="error" lowContrast title="Not saved." subtitle={errorText(assign.error) ?? ''} hideCloseButton />}
        <Select id="ab-berth" labelText="Berth" value={berth} onChange={(e) => setBerth(e.target.value)}>
          {fits.map((b) => <SelectItem key={b.code} value={b.code} disabled={!b.ok} text={`Berth ${b.code} · ${b.max_loa_m} m, ${b.max_draught_m} m${b.ok ? '' : ' · does not fit'}`} />)}
        </Select>
        <DateTimeInput id="ab-start" label="Alongside from" value={start} onChange={setStart} helper={`Port time (${tz})`} />
      </Stack>
    </Modal>
  )
}
