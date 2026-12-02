import { useState } from 'react'
import {
  Button, FileUploaderButton, InlineNotification, Modal, Stack, Table, TableBody, TableCell, TableHead, TableHeader, TableRow, TextArea,
} from '@carbon/react'
import { Download } from '@carbon/icons-react'
import { useCurrentPort, useImportPlan, useSummary } from '../api/hooks'
import { ApiError } from '../api/client'
import type { PlanImportResult, PlanRow } from '../api/types'
import { fromPortInput, toPortInput, usePortTime } from '../lib/format'

const TEMPLATE = 'call,berth,start\nDQM-0380,Q2,2026-12-03 15:30\nMV Sample Tern,Q2,20:30\n'

/** Reads "2026-12-03 15:30", "03/12/2026 15:30" or "15:30" (today) as port time. */
function parseStart(raw: string, tz: string, now: string): string | null {
  const s = raw.trim()
  let m = s.match(/^(\d{4})-(\d{2})-(\d{2})[ T](\d{1,2}):(\d{2})$/)
  if (m) return fromPortInput(`${m[1]}-${m[2]}-${m[3]}T${m[4].padStart(2, '0')}:${m[5]}`, tz)
  m = s.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4}) (\d{1,2}):(\d{2})$/)
  if (m) return fromPortInput(`${m[3]}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}T${m[4].padStart(2, '0')}:${m[5]}`, tz)
  m = s.match(/^(\d{1,2}):(\d{2})$/)
  if (m) return fromPortInput(`${toPortInput(now, tz).slice(0, 10)}T${m[1].padStart(2, '0')}:${m[2]}`, tz)
  return null
}

/** Rows from a CSV file or cells pasted from Excel (tab, comma or semicolon separated). */
function parse(text: string, tz: string, now: string): { rows: PlanRow[]; bad: string[] } {
  const lines = text.split(/\r?\n/).map((l) => l.trim()).filter(Boolean)
  const rows: PlanRow[] = [], bad: string[] = []
  lines.forEach((line, i) => {
    const sep = line.includes('\t') ? '\t' : line.includes(';') ? ';' : ','
    const [call = '', berth = '', start = ''] = line.split(sep).map((x) => x.trim().replace(/^"|"$/g, ''))
    if (i === 0 && /berth/i.test(berth)) return // header row
    const iso = parseStart(start, tz, now)
    if (!call || !berth || !iso) { bad.push(`Line ${i + 1}: “${line}” needs a call, a berth and a start time.`); return }
    rows.push({ call, berth: berth.replace(/^berth\s*/i, ''), start: iso })
  })
  return { rows, bad }
}

export function PlanImportModal({ open, onClose }: { open: boolean; onClose: () => void }) {
  const port = useCurrentPort()
  const tz = port?.timezone ?? 'Asia/Muscat'
  const now = useSummary().data?.now ?? new Date().toISOString()
  const { time } = usePortTime()
  const save = useImportPlan()
  const [text, setText] = useState('')
  const [result, setResult] = useState<PlanImportResult | null>(null)
  const { rows, bad } = parse(text, tz, now)
  const close = () => { setText(''); setResult(null); save.reset(); onClose() }

  return (
    <Modal open={open} size="md" modalHeading="Import a berth plan" modalLabel={port?.name}
      primaryButtonText={result ? 'Done' : `Apply ${rows.length || ''} ${rows.length === 1 ? 'row' : 'rows'}`.replace('  ', ' ')} secondaryButtonText={result ? undefined : 'Cancel'}
      onRequestClose={close} primaryButtonDisabled={!result && (rows.length === 0 || save.isPending)}
      onRequestSubmit={() => (result ? close() : save.mutate(rows, { onSuccess: setResult }))}>
      <Stack gap={5}>
        <p className="pc-sub">The plan from the berthing meeting or a spreadsheet: one row per ship with the call reference or vessel name, the berth and the start time in port time. Each row is checked against the berth’s length, draught and cargo.</p>
        {save.isError && <InlineNotification kind="error" lowContrast title="Not imported." subtitle={save.error instanceof ApiError ? save.error.message : ''} hideCloseButton />}
        {result ? (
          <>
            <InlineNotification kind={result.problems.length ? 'warning' : 'success'} lowContrast hideCloseButton
              title={`${result.applied} ${result.applied === 1 ? 'ship' : 'ships'} planned.`}
              subtitle={result.problems.length ? `${result.problems.length} rows were not applied.` : 'Everyone involved has been told.'} />
            {result.problems.map((p) => <p key={p.row} className="pc-sub">Row {p.row} ({p.call}): {p.message}</p>)}
          </>
        ) : (
          <>
            <div className="pc-actions">
              <FileUploaderButton labelText="Choose a CSV file" accept={['.csv', '.txt']} buttonKind="tertiary" size="md" disableLabelChanges
                onChange={async (e: React.ChangeEvent<HTMLInputElement>) => { const f = e.target.files?.[0]; if (f) setText(await f.text()) }} />
              <Button kind="ghost" size="md" renderIcon={Download} onClick={() => {
                const a = document.createElement('a')
                a.href = `data:text/csv;charset=utf-8,${encodeURIComponent(TEMPLATE)}`
                a.download = 'berth-plan-template.csv'
                a.click()
              }}>Template</Button>
            </div>
            <TextArea id="plan-paste" labelText="Or paste cells from Excel" rows={5} value={text} onChange={(e) => setText(e.target.value)}
              placeholder={'DQM-0380\tQ2\t15:30\nMV Sample Tern\tQ2\t2026-12-03 20:30'} />
            {bad.map((m) => <p key={m} className="pc-sub pc-danger-text">{m}</p>)}
            {rows.length > 0 && (
              <div className="pc-preview">
                <Table size="sm" aria-label="Rows to import">
                  <TableHead><TableRow><TableHeader>Call</TableHeader><TableHeader>Berth</TableHeader><TableHeader>Start</TableHeader></TableRow></TableHead>
                  <TableBody>{rows.map((r, i) => <TableRow key={i}><TableCell>{r.call}</TableCell><TableCell>{r.berth}</TableCell><TableCell>{time(r.start)}</TableCell></TableRow>)}</TableBody>
                </Table>
              </div>
            )}
          </>
        )}
      </Stack>
    </Modal>
  )
}
