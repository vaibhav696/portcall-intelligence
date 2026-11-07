import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from 'react'
import type { Role } from '../api/types'

export const ROLES: { id: Role; label: string }[] = [
  { id: 'port_authority', label: 'Port Authority' },
  { id: 'shipping_agent', label: 'Shipping Agent' },
  { id: 'terminal_operator', label: 'Terminal Operator' },
  { id: 'marine', label: 'Marine Department' },
]

// Demo sign-in: the agency used when acting as a shipping agent.
export const DEMO_AGENT = 'Sample Agency'

interface Session {
  port: string
  setPort: (code: string) => void
  role: Role
  setRole: (role: Role) => void
  dark: boolean
  setDark: (dark: boolean) => void
}

const Ctx = createContext<Session | null>(null)

function stored<T extends string>(key: string, fallback: T): T {
  try {
    return (localStorage.getItem(key) as T | null) ?? fallback
  } catch {
    return fallback
  }
}

function store(key: string, value: string) {
  try {
    localStorage.setItem(key, value)
  } catch {
    /* storage unavailable: keep in memory only */
  }
}

export function SessionProvider({ children }: { children: ReactNode }) {
  const [port, setPort] = useState<string>(() => stored('pc.port', 'OMSOH'))
  const [role, setRole] = useState<Role>(() => stored<Role>('pc.role', 'port_authority'))
  const [dark, setDark] = useState(() => stored('pc.theme', matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light') === 'dark')

  useEffect(() => store('pc.port', port), [port])
  useEffect(() => store('pc.role', role), [role])
  useEffect(() => store('pc.theme', dark ? 'dark' : 'light'), [dark])

  const value = useMemo(() => ({ port, setPort, role, setRole, dark, setDark }), [port, role, dark])
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>
}

export function useSession(): Session {
  const s = useContext(Ctx)
  if (!s) throw new Error('useSession outside SessionProvider')
  return s
}
