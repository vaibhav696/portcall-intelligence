import { useMemo, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import {
  Button,
  DataTable,
  DataTableSkeleton,
  Dropdown,
  InlineNotification,
  Pagination,
  Table,
  TableBody,
  TableCell,
  TableContainer,
  TableHead,
  TableHeader,
  TableRow,
  TableToolbar,
  TableToolbarContent,
  TableToolbarSearch,
} from '@carbon/react'
import { useCalls, useCurrentPort, usePositions, useSummary } from '../api/hooks'
import type { Call } from '../api/types'
import { Add } from '@carbon/icons-react'
import { EtaDelta, ReadinessMeter, RiskTag } from '../components/bits'
import { AddCallModal } from '../components/CallForms'
import { VesselMap } from '../components/VesselMap'
import { Insights } from '../components/Insights'
import { duration, usePortTime } from '../lib/format'
import { ROLES, useSession } from '../lib/session'

type Filter = 'all' | 'high' | 'conflict' | 'soon'

const FILTERS: { id: Filter; label: string }[] = [
  { id: 'all', label: 'All calls' },
  { id: 'high', label: 'High risk' },
  { id: 'conflict', label: 'Berth conflicts' },
  { id: 'soon', label: 'Arriving in 4 hours' },
]

function Kpis() {
  const s = useSummary().data
  const port = useCurrentPort()
  const thr = (port?.eta_threshold_minutes ?? 120) / 60
  const tile = (label: string, value: string | number, note: string, tone = '') => (
    <div className={`pc-kpi ${tone}`}>
      <span className="pc-kpi__label">{label}</span>
      <span className="pc-kpi__value">{value}</span>
      <span className="pc-kpi__note">{note}</span>
    </div>
  )
  return (
    <section className="pc-kpis" aria-label="Summary" data-tour="kpis">
      {tile('Port calls tracked', s?.calls ?? '–', 'Expected, at anchor or alongside')}
      {tile(`ETA moved over ${thr} h`, s?.material_eta_changes ?? '–', port?.features.predicted_eta ? 'AIS prediction against the reported ETA' : 'Needs AIS', s?.material_eta_changes ? 'pc-kpi--warning' : '')}
      {s?.conflicts == null
        ? tile('Berth conflicts', 'n/a', 'Add the port’s berths to check')
        : tile('Berth conflicts', s.conflicts, 'Planned berth busy on arrival', s.conflicts ? 'pc-kpi--danger' : '')}
      {s?.waiting_minutes == null
        ? tile('Alerts to acknowledge', s?.open_alerts ?? '–', 'For your role')
        : tile('Predicted waiting', duration(s.waiting_minutes), 'Sum across tracked calls')}
    </section>
  )
}

function Attention({ calls }: { calls: Call[] }) {
  const items = calls.filter((c) => c.risk !== 'low' && c.status !== 'alongside').slice(0, 5)
  return (
    <section className="pc-panel" aria-labelledby="attention-h" data-tour="attention">
      <div className="pc-panel__head">
        <h2 id="attention-h">Needs attention</h2>
        <span>{items.length} calls</span>
      </div>
      {items.length === 0 ? (
        <div className="pc-panel__body"><p className="pc-sub">Every call is on plan.</p></div>
      ) : (
        <ul className="pc-attention">
          {items.map((c) => (
            <li key={c.id}>
              <Link to={`/calls/${c.id}`}>
                <strong>{c.vessel}</strong>
                <span>{c.reason}</span>
                <RiskTag risk={c.risk} />
              </Link>
            </li>
          ))}
        </ul>
      )}
    </section>
  )
}

export default function ControlTower() {
  const { role, dark } = useSession()
  const port = useCurrentPort()
  const calls = useCalls()
  const positions = usePositions()
  const navigate = useNavigate()
  const { time } = usePortTime()
  const [filter, setFilter] = useState<Filter>('all')
  const [page, setPage] = useState(1)
  const [pageSize, setPageSize] = useState(10)
  const planning = port?.features.berth_planner ?? false
  const [adding, setAdding] = useState(false)
  const thr = port?.eta_threshold_minutes ?? 120

  const rows = useMemo(() => {
    const all = calls.data ?? []
    const now = Date.now()
    return all.filter((c) =>
      filter === 'high' ? c.risk === 'high'
        : filter === 'conflict' ? c.conflict
        : filter === 'soon' ? c.status === 'expected' && +new Date(c.predicted_eta) - now < 4 * 3600_000
        : true)
  }, [calls.data, filter])

  const headers = [
    { key: 'vessel', header: 'Vessel' },
    { key: 'reference', header: port?.reference_label ?? 'Reference' },
    { key: 'reported', header: 'Reported ETA' },
    { key: 'predicted', header: port?.features.predicted_eta ? 'Predicted ETA' : 'ETA' },
    { key: 'delta', header: 'Difference' },
    ...(planning ? [{ key: 'berth', header: 'Berth' }, { key: 'ready', header: 'Berth ready' }, { key: 'wait', header: 'Wait' }] : []),
    { key: 'risk', header: 'Risk' },
    { key: 'readiness', header: 'Readiness' },
    ...(role !== 'shipping_agent' ? [{ key: 'agent', header: 'Agent' }] : []),
  ]
  const byId = new Map(rows.map((c) => [String(c.id), c]))
  const tableRows = rows.map((c) => ({ id: String(c.id), vessel: c.vessel, reference: c.reference, agent: c.agent }))
  const visible = tableRows.slice((page - 1) * pageSize, page * pageSize)

  const cell = (c: Call, key: string) => {
    switch (key) {
      case 'vessel': return <><strong>{c.vessel}</strong><span className="pc-sub">{c.ship_type}</span></>
      case 'reference': return <span className="pc-num">{c.reference}</span>
      case 'reported': return <span className="pc-num">{time(c.reported_eta)}</span>
      case 'predicted': return <span className="pc-num"><strong>{time(c.predicted_eta)}</strong>{c.confidence_min ? <span className="pc-sub">±{c.confidence_min} m</span> : null}</span>
      case 'delta': return c.status === 'expected' && c.eta_source !== 'ais' ? <span className="pc-sub">No AIS</span> : c.status === 'expected' ? <EtaDelta delta={c.delta_min} threshold={thr} /> : <span className="pc-sub">{c.status === 'alongside' ? 'Alongside' : 'Arrived'}</span>
      case 'berth': return c.berth ?? <span className={c.status === 'alongside' ? 'pc-sub' : 'pc-danger-text'}>Not planned</span>
      case 'ready': return <span className={`pc-num ${c.conflict ? 'pc-danger-text' : ''}`}>{time(c.berth_ready)}</span>
      case 'wait': return <span className={`pc-num ${c.wait_min >= 120 ? 'pc-danger-text' : ''}`}>{duration(c.wait_min)}</span>
      case 'risk': return <RiskTag risk={c.risk} />
      case 'readiness': return <ReadinessMeter r={c.readiness} />
      case 'agent': return c.agent
      default: return null
    }
  }

  return (
    <div className="pc-page">
      <div className="pc-page__header">
        <div>
          <h1>Port Call Control Tower</h1>
          <p>{port?.name ?? '…'} · {ROLES.find((r) => r.id === role)?.label}{role === 'shipping_agent' ? ' · your vessels only' : ''}</p>
        </div>
        <div className="pc-actions">
          <span className="pc-sub">Sample data{port?.features.predicted_eta ? ' · positions from the AIS replay' : ''}</span>
          {role !== 'terminal_operator' && <Button renderIcon={Add} onClick={() => setAdding(true)}>Add a port call</Button>}
        </div>
      </div>
      <AddCallModal key={`add-${adding}`} open={adding} onClose={() => setAdding(false)} onAdded={(id) => navigate(`/calls/${id}`)} />

      {calls.isError && <InlineNotification kind="error" title="Could not load port calls." subtitle="Check that the API is running, then reload." lowContrast />}

      <Kpis />

      <div className="pc-split">
        <section className="pc-panel" aria-labelledby="map-h" data-tour="map">
          <div className="pc-panel__head">
            <h2 id="map-h">Approach and berths</h2>
            <span>Select a vessel to open the call</span>
          </div>
          <VesselMap data={positions.data} dark={dark} onSelect={(id) => navigate(`/calls/${id}`)} />
          <div className="pc-map-legend">
            <span><i style={{ background: '#24a148' }} />On plan</span>
            <span><i style={{ background: '#f1c21b' }} />Medium risk</span>
            <span><i style={{ background: '#da1e28' }} />High risk</span>
            <span><i style={{ background: '#fff', border: '3px solid #eb4a26' }} />Pilot boarding point</span>
          </div>
        </section>
        <Attention calls={calls.data ?? []} />
      </div>

      <Insights calls={calls.data ?? []} />

      {calls.isLoading ? (
        <DataTableSkeleton headers={headers} rowCount={6} showHeader={false} />
      ) : (
        <DataTable rows={visible} headers={headers} isSortable={false}>
          {({ rows: dtRows, headers: dtHeaders, getHeaderProps, getRowProps, getTableProps, getTableContainerProps, onInputChange }) => (
            <TableContainer title="Port calls" description="Sorted by risk, then predicted arrival." {...getTableContainerProps()}>
              <TableToolbar aria-label="Port call filters">
                <TableToolbarContent>
                  <TableToolbarSearch persistent onChange={(e) => typeof e !== 'string' && onInputChange(e)} placeholder={`Search vessel, ${port?.reference_label === 'SCN' ? 'SCN' : 'reference'} or agent`} />
                  <Dropdown id="call-filter" type="inline" titleText="Show" label="" size="lg"
                    items={FILTERS.filter((f) => planning || f.id !== 'conflict')} itemToString={(f) => (f ? f.label : '')}
                    selectedItem={FILTERS.find((f) => f.id === filter)}
                    onChange={({ selectedItem }) => { if (selectedItem) { setFilter(selectedItem.id); setPage(1) } }} />
                </TableToolbarContent>
              </TableToolbar>
              <Table {...getTableProps()} className="pc-table" size="lg">
                <TableHead>
                  <TableRow>
                    {dtHeaders.map((h) => <TableHeader {...getHeaderProps({ header: h })} key={h.key}>{h.header}</TableHeader>)}
                  </TableRow>
                </TableHead>
                <TableBody>
                  {dtRows.length === 0 && (
                    <TableRow><TableCell colSpan={headers.length}>No calls match this filter.</TableCell></TableRow>
                  )}
                  {dtRows.map((r) => {
                    const c = byId.get(r.id)!
                    return (
                      <TableRow {...getRowProps({ row: r })} key={r.id} className={`pc-row--${c.status === 'alongside' ? 'low' : c.risk}`}
                        onClick={() => navigate(`/calls/${c.id}`)} tabIndex={0}
                        onKeyDown={(e: React.KeyboardEvent) => e.key === 'Enter' && navigate(`/calls/${c.id}`)}>
                        {dtHeaders.map((h) => <TableCell key={h.key}>{cell(c, h.key)}</TableCell>)}
                      </TableRow>
                    )
                  })}
                </TableBody>
              </Table>
              <Pagination page={page} pageSize={pageSize} pageSizes={[10, 25, 50]} totalItems={tableRows.length}
                onChange={({ page: p, pageSize: s }) => { setPage(p); setPageSize(s) }} />
            </TableContainer>
          )}
        </DataTable>
      )}
    </div>
  )
}
