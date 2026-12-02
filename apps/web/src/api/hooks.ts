import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { api, DEMO } from './client'
import type {
  Alert, Call, CallDetail, Contact, NewCall, NewUpdate, OutboxMessage, PlanImportResult, PlanRow, Port, Positions, ReadinessItem,
  Schedule, SharedCall, Summary, WhatIfChange, WhatIfResult,
} from './types'
import { useSession } from '../lib/session'

const LIVE = 5_000 // the worker refreshes predictions every few seconds

export function usePorts() {
  const { role } = useSession()
  return useQuery({ queryKey: ['ports'], queryFn: () => api<Port[]>('/ports', role), staleTime: 30_000 })
}

export function useCurrentPort(): Port | undefined {
  const { port } = useSession()
  return usePorts().data?.find((p) => p.code === port)
}

export function useSummary() {
  const { port, role } = useSession()
  return useQuery({ queryKey: ['summary', port, role], queryFn: () => api<Summary>(`/ports/${port}/summary`, role), refetchInterval: LIVE })
}

export function useCalls() {
  const { port, role } = useSession()
  return useQuery({ queryKey: ['calls', port, role], queryFn: () => api<Call[]>(`/ports/${port}/calls`, role), refetchInterval: LIVE })
}

export function useCall(id: number) {
  const { role } = useSession()
  return useQuery({ queryKey: ['call', id, role], queryFn: () => api<CallDetail>(`/calls/${id}`, role), refetchInterval: LIVE })
}

export function usePositions() {
  const { port, role } = useSession()
  return useQuery({ queryKey: ['positions', port, role], queryFn: () => api<Positions>(`/ports/${port}/positions`, role), refetchInterval: LIVE })
}

export function useSchedule(enabled: boolean) {
  const { port, role } = useSession()
  return useQuery({ queryKey: ['schedule', port, role], queryFn: () => api<Schedule>(`/ports/${port}/schedule`, role), refetchInterval: LIVE, enabled })
}

export function useAlerts() {
  const { port, role } = useSession()
  return useQuery({ queryKey: ['alerts', port, role], queryFn: () => api<Alert[]>(`/ports/${port}/alerts`, role), refetchInterval: LIVE })
}

function useInvalidate() {
  const qc = useQueryClient()
  return () => qc.invalidateQueries()
}

export function useDecide(callId: number) {
  const { role } = useSession()
  const invalidate = useInvalidate()
  return useMutation({
    mutationFn: (body: { option_key: string; accept: boolean; reason?: string }) =>
      api<CallDetail>(`/calls/${callId}/decisions`, role, { method: 'POST', body: JSON.stringify(body) }),
    onSuccess: invalidate,
  })
}

export function useAck() {
  const { role } = useSession()
  const invalidate = useInvalidate()
  return useMutation({ mutationFn: (id: number) => api<void>(`/alerts/${id}/ack`, role, { method: 'POST' }), onSuccess: invalidate })
}

export function useSetIntegration() {
  const { port, role } = useSession()
  const invalidate = useInvalidate()
  return useMutation({
    mutationFn: ({ system, enabled }: { system: string; enabled: boolean }) =>
      api<Port>(`/ports/${port}/integrations/${system}`, role, { method: 'PUT', body: JSON.stringify({ enabled }) }),
    onSuccess: invalidate,
  })
}

export function useSetThreshold() {
  const { port, role } = useSession()
  const invalidate = useInvalidate()
  return useMutation({
    mutationFn: (minutes: number) =>
      api<Port>(`/ports/${port}`, role, { method: 'PATCH', body: JSON.stringify({ eta_threshold_minutes: minutes }) }),
    onSuccess: invalidate,
  })
}

export interface AccuracyPoint { hours_before: number; mean_abs_error_min: number; p90_error_min: number; samples: number }

/** Demo only: backtest of the ETA model on the scenario tracks. */
export function useAccuracy() {
  const { role } = useSession()
  return useQuery({ queryKey: ['accuracy'], queryFn: () => api<AccuracyPoint[]>('/insights/accuracy', role), enabled: DEMO, staleTime: Infinity })
}

/** Re-runs the plan with the scenario applied. Nothing is saved; it refreshes as the clock moves. */
export function useWhatIf(changes: WhatIfChange[]) {
  const { port, role } = useSession()
  return useQuery({
    queryKey: ['whatif', port, role, JSON.stringify(changes)],
    queryFn: () => api<WhatIfResult>(`/ports/${port}/whatif`, role, { method: 'POST', body: JSON.stringify({ changes }) }),
    enabled: changes.length > 0,
    refetchInterval: 15_000,
    placeholderData: (prev) => prev,
    retry: false,
  })
}

// ---------- manual entry: works at a port with no systems connected ----------

export function useAddCall() {
  const { port, role } = useSession()
  const invalidate = useInvalidate()
  return useMutation({
    mutationFn: (body: NewCall) => api<CallDetail>(`/ports/${port}/calls`, role, { method: 'POST', body: JSON.stringify(body) }),
    onSuccess: invalidate,
  })
}

export function useLogUpdate(callId: number) {
  const { role } = useSession()
  const invalidate = useInvalidate()
  return useMutation({
    mutationFn: (body: NewUpdate) =>
      api<CallDetail | { id: number; departed: true }>(`/calls/${callId}/updates`, role, { method: 'POST', body: JSON.stringify(body) }),
    onSuccess: invalidate,
  })
}

export function useSetReady(callId: number) {
  const { role } = useSession()
  const invalidate = useInvalidate()
  return useMutation({
    mutationFn: ({ key, done }: { key: string; done: boolean }) =>
      api<CallDetail>(`/calls/${callId}/readiness/${key}`, role, { method: 'PUT', body: JSON.stringify({ done }) }),
    onSuccess: invalidate,
  })
}

export function useAssignBerth(callId: number) {
  const { role } = useSession()
  const invalidate = useInvalidate()
  return useMutation({
    mutationFn: (body: { berth: string; start: string }) =>
      api<CallDetail>(`/calls/${callId}/berth`, role, { method: 'PUT', body: JSON.stringify(body) }),
    onSuccess: invalidate,
  })
}

export function useImportPlan() {
  const { port, role } = useSession()
  const invalidate = useInvalidate()
  return useMutation({
    mutationFn: (rows: PlanRow[]) => api<PlanImportResult>(`/ports/${port}/berth-plan`, role, { method: 'POST', body: JSON.stringify({ rows }) }),
    onSuccess: invalidate,
  })
}

export function useSetReadinessItems() {
  const { port, role } = useSession()
  const invalidate = useInvalidate()
  return useMutation({
    mutationFn: (items: ReadinessItem[]) => api<Port>(`/ports/${port}/readiness`, role, { method: 'PUT', body: JSON.stringify({ items }) }),
    onSuccess: invalidate,
  })
}

export function useContacts(enabled: boolean) {
  const { port, role } = useSession()
  return useQuery({ queryKey: ['contacts', port, role], queryFn: () => api<Contact[]>(`/ports/${port}/contacts`, role), enabled })
}

export function useAddContact() {
  const { port, role } = useSession()
  const invalidate = useInvalidate()
  return useMutation({
    mutationFn: (body: Omit<Contact, 'id'>) => api<Contact>(`/ports/${port}/contacts`, role, { method: 'POST', body: JSON.stringify(body) }),
    onSuccess: invalidate,
  })
}

export function useDeleteContact() {
  const { role } = useSession()
  const invalidate = useInvalidate()
  return useMutation({ mutationFn: (id: number) => api<void>(`/contacts/${id}`, role, { method: 'DELETE' }), onSuccess: invalidate })
}

export function useOutbox(enabled: boolean) {
  const { port, role } = useSession()
  return useQuery({ queryKey: ['outbox', port, role], queryFn: () => api<OutboxMessage[]>(`/ports/${port}/outbox`, role), refetchInterval: LIVE, enabled })
}

/** One call as seen through a shared link, without signing in. */
export function useShared(token: string) {
  const { role } = useSession()
  return useQuery({ queryKey: ['shared', token], queryFn: () => api<SharedCall>(`/share/${token}`, role), refetchInterval: 30_000, retry: false })
}
