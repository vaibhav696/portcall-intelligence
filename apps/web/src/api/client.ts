import type { Role } from './types'
import { DEMO_AGENT } from '../lib/session'
import { supabase } from '../lib/supabase'

export class ApiError extends Error {
  status: number
  constructor(status: number, message: string) {
    super(message)
    this.status = status
  }
}

/** True when built for a static host (GitHub Pages): the in-browser demo engine answers instead of the API. */
export const DEMO = import.meta.env.VITE_DEMO === 'true'

async function demoApi<T>(path: string, role: Role, init: RequestInit): Promise<T> {
  const { demoEngine, DemoError } = await import('../demo/engine')
  await new Promise((r) => setTimeout(r, 60)) // feel like a network call
  try {
    const body = typeof init.body === 'string' ? JSON.parse(init.body) : null
    return demoEngine().handle(init.method ?? 'GET', path, role, body) as T
  } catch (e) {
    if (e instanceof DemoError) throw new ApiError(e.status, e.message)
    throw e
  }
}

export async function api<T>(path: string, role: Role, init: RequestInit = {}): Promise<T> {
  if (DEMO) return demoApi<T>(path, role, init)
  // Signed in: the API checks the Supabase token and reads the role from the profile.
  // Open demo: the role picked in the header travels as a plain header.
  const token = supabase ? (await supabase.auth.getSession()).data.session?.access_token : undefined
  const identity: Record<string, string> = token ? { Authorization: `Bearer ${token}` } : { 'X-Role': role, 'X-Agent': DEMO_AGENT }
  const res = await fetch(`/api${path}`, {
    ...init,
    headers: { 'Content-Type': 'application/json', ...identity, ...init.headers },
  })
  if (!res.ok) {
    let detail = res.statusText
    try {
      const body = await res.json()
      detail = typeof body.detail === 'string' ? body.detail : JSON.stringify(body.detail)
    } catch {
      /* not JSON */
    }
    throw new ApiError(res.status, detail)
  }
  return res.status === 204 ? (undefined as T) : ((await res.json()) as T)
}
