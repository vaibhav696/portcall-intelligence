import { useEffect, useState, type ReactNode } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'
import {
  Button,
  Dropdown,
  Header,
  HeaderGlobalAction,
  HeaderGlobalBar,
  HeaderMenuButton,
  HeaderName,
  HeaderPanel,
  SideNav,
  SideNavDivider,
  SideNavItems,
  SideNavLink,
  SkipToContent,
  Tag,
} from '@carbon/react'
import { Asleep, Chemistry, Dashboard, Help, Light, Logout, Notification, NotificationNew, Renew, Settings, Timeline, UserAvatar, UserProfile } from '@carbon/icons-react'
import { useQueryClient } from '@tanstack/react-query'
import { useTour } from './Tour'
import { DEMO } from '../api/client'
import { useAlerts, useCurrentPort, usePorts, useSummary } from '../api/hooks'
import { ROLES, useSession } from '../lib/session'
import { roleLabel, useAuth } from '../lib/auth'
import { usePortTime } from '../lib/format'
import { Mark } from './Mark'


function ContextBar() {
  const { start } = useTour()
  const qc = useQueryClient()
  const { port, setPort, role, setRole } = useSession()
  const { enabled: signedIn, profile } = useAuth()
  const ports = usePorts().data ?? []
  const summary = useSummary().data
  const { time } = usePortTime()
  const current = ports.find((p) => p.code === port)
  return (
    <div className="pc-contextbar">
      <Dropdown
        id="port"
        titleText="Community"
        label="Select a port"
        size="sm"
        items={ports}
        itemToString={(p) => (p ? p.name : '')}
        selectedItem={current ?? null}
        onChange={({ selectedItem }) => selectedItem && setPort(selectedItem.code)}
      />
      {signedIn ? (
        <div className="pc-whoami">
          <span className="cds--label">Signed in as</span>
          <span className="pc-whoami__value">{profile?.full_name} · <strong>{roleLabel(role)}</strong></span>
        </div>
      ) : (
        <Dropdown
          id="role"
          titleText="Signed in as (demo)"
          label="Select a role"
          size="sm"
          items={ROLES}
          itemToString={(r) => (r ? r.label : '')}
          selectedItem={ROLES.find((r) => r.id === role) ?? null}
          onChange={({ selectedItem }) => selectedItem && setRole(selectedItem.id)}
        />
      )}
      <span className="pc-contextbar__spacer" />
      <Button kind="ghost" size="sm" renderIcon={Help} onClick={start}>Guided tour</Button>
      {DEMO && (
        <Button kind="ghost" size="sm" renderIcon={Renew} onClick={async () => { const { restartDemo } = await import('../demo/engine'); restartDemo(); qc.invalidateQueries() }}>
          Restart demo
        </Button>
      )}
      <div className="pc-clock" aria-live="off">
        <span className="pc-live" aria-hidden="true" />
        <span className="pc-clock__time">{time(summary?.now)}</span>
        <Tag type="cool-gray" size="sm">Demo clock</Tag>
      </div>
    </div>
  )
}

function UserMenu({ onClose }: { onClose: () => void }) {
  const { profile, signOut } = useAuth()
  const navigate = useNavigate()
  if (!profile) return null
  return (
    <div className="pc-usermenu" id="pc-user-panel">
      <p className="pc-usermenu__name">{profile.full_name}</p>
      <p className="pc-usermenu__meta">{profile.email}</p>
      <p className="pc-usermenu__meta">{profile.organisation} · {roleLabel(profile.role)}</p>
      <Button kind="ghost" size="sm" renderIcon={UserProfile} onClick={() => { onClose(); navigate('/profile') }}>Profile and role</Button>
      <Button kind="ghost" size="sm" renderIcon={Logout} onClick={async () => { onClose(); await signOut(); navigate('/signin', { replace: true }) }}>Sign out</Button>
    </div>
  )
}

export function AppShell({ children }: { children: ReactNode }) {
  const [navOpen, setNavOpen] = useState(false)
  const [userOpen, setUserOpen] = useState(false)
  const { enabled: signedIn } = useAuth()
  useEffect(() => {
    if (!userOpen) return
    const close = (e: MouseEvent) => {
      const t = e.target as Element | null
      if (!t?.closest('.pc-user-panel, [aria-controls="pc-user-panel"]')) setUserOpen(false)
    }
    window.addEventListener('click', close)
    return () => window.removeEventListener('click', close)
  }, [userOpen])
  const { dark, setDark } = useSession()
  const { pathname } = useLocation()
  const navigate = useNavigate()
  const port = useCurrentPort()
  const open = (useAlerts().data ?? []).filter((a) => !a.acknowledged).length
  const berthReady = port?.features.berth_planner ?? true

  const nav = (to: string, label: string, Icon: typeof Dashboard, disabled = false) => (
    <SideNavLink
      renderIcon={Icon}
      href={to}
      isActive={to === '/tower' ? pathname === '/tower' || pathname.startsWith('/calls') : pathname.startsWith(to)}
      onClick={(e: React.MouseEvent) => { e.preventDefault(); setNavOpen(false); navigate(to) }}
      aria-disabled={disabled || undefined}
      title={disabled ? 'No berths registered at this port yet' : undefined}
    >
      {label}
    </SideNavLink>
  )

  return (
    <>
      <Header aria-label="PortCall Intelligence">
        <SkipToContent />
        <HeaderMenuButton aria-label={navOpen ? 'Close menu' : 'Open menu'} isActive={navOpen} onClick={() => setNavOpen(!navOpen)} isCollapsible />
        <HeaderName href="/" prefix="" onClick={(e: React.MouseEvent) => { e.preventDefault(); navigate('/') }}>
          <span className="pc-mark"><Mark /> PortCall Intelligence</span>
        </HeaderName>
        <HeaderGlobalBar>
          <HeaderGlobalAction aria-label={`Alerts, ${open} to acknowledge`} onClick={() => navigate('/alerts')}>
            {open ? <NotificationNew size={20} /> : <Notification size={20} />}
          </HeaderGlobalAction>
          <HeaderGlobalAction aria-label={dark ? 'Switch to light theme' : 'Switch to dark theme'} onClick={() => setDark(!dark)} tooltipAlignment="end">
            {dark ? <Light size={20} /> : <Asleep size={20} />}
          </HeaderGlobalAction>
          {signedIn && (
            <HeaderGlobalAction aria-label="Your account" aria-controls="pc-user-panel" aria-expanded={userOpen} isActive={userOpen} onClick={() => setUserOpen(!userOpen)} tooltipAlignment="end">
              <UserAvatar size={20} />
            </HeaderGlobalAction>
          )}
        </HeaderGlobalBar>
        {signedIn && (
          <HeaderPanel className="pc-user-panel" expanded={userOpen} aria-label="Your account" onHeaderPanelFocus={() => setUserOpen(false)}>
            <UserMenu onClose={() => setUserOpen(false)} />
          </HeaderPanel>
        )}
        <SideNav aria-label="Main navigation" expanded={navOpen} isPersistent onOverlayClick={() => setNavOpen(false)} onSideNavBlur={() => setNavOpen(false)}>
          <SideNavItems>
            {nav('/tower', 'Control Tower', Dashboard)}
            {berthReady ? nav('/berths', 'Berth Planner', Timeline) : nav('/berths', 'Berth Planner', Timeline, true)}
            {nav('/whatif', 'What-if simulator', Chemistry)}
            {nav('/alerts', open ? `Alerts (${open})` : 'Alerts', Notification)}
            <SideNavDivider />
            {nav('/settings', 'Port Settings', Settings)}
          </SideNavItems>
        </SideNav>
      </Header>
      <main id="main-content" className="pc-content">
        <ContextBar />
        {children}
      </main>
    </>
  )
}
