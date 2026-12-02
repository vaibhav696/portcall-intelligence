import { useEffect, useRef, type ReactNode } from 'react'
import { Navigate, Route, Routes, useLocation, useNavigate } from 'react-router-dom'
import { TourProvider } from './components/Tour'
import Landing from './pages/Landing'
import { Loading, Theme } from '@carbon/react'
import { AppShell } from './components/AppShell'
import { useSession } from './lib/session'
import ControlTower from './pages/ControlTower'
import CallDetailPage from './pages/CallDetail'
import BerthPlanner from './pages/BerthPlanner'
import Alerts from './pages/Alerts'
import PortSettings from './pages/PortSettings'
import WhatIf from './pages/WhatIf'
import Profile from './pages/Profile'
import Share from './pages/Share'
import { ForgotPassword, ResetPassword, SignIn, SignUp } from './pages/Auth'
import { useAuth } from './lib/auth'

/** App screens need a signed-in user when Supabase is configured. */
function RequireAuth({ children }: { children: ReactNode }) {
  const { enabled, ready, session, recovering } = useAuth()
  const { pathname } = useLocation()
  if (!enabled) return children
  if (!ready) return <Loading withOverlay description="Checking your sign-in" />
  if (recovering) return <Navigate to="/reset" replace />
  if (!session) return <Navigate to="/signin" replace state={{ from: pathname }} />
  return children
}

/** Sign-in pages: skip them when already signed in, and when sign-in is off. */
function GuestOnly({ children }: { children: ReactNode }) {
  const { enabled, ready, session, recovering } = useAuth()
  if (!enabled) return <Navigate to="/tower" replace />
  if (!ready) return <Loading withOverlay description="Checking your sign-in" />
  if (recovering) return <Navigate to="/reset" replace />
  if (session) return <Navigate to="/tower" replace />
  return children
}

/** After an email link (confirm sign-up, reset password) send the user to the right screen. */
function EmailLinkLanding() {
  const { fromEmailLink, ready, session, recovering, linkError } = useAuth()
  const navigate = useNavigate()
  const done = useRef(false)
  useEffect(() => {
    if (done.current || !ready) return
    if (recovering) { done.current = true; navigate('/reset', { replace: true }) }
    else if (fromEmailLink && session) { done.current = true; navigate('/tower', { replace: true }) }
    else if (linkError) { done.current = true; navigate('/signin', { replace: true }) }
  }, [fromEmailLink, ready, session, recovering, linkError, navigate])
  return null
}

export default function App() {
  const { dark } = useSession()
  return (
    <Theme theme={dark ? 'g100' : 'g10'} style={{ minHeight: '100vh', background: 'var(--cds-background)' }}>
      <TourProvider>
        <EmailLinkLanding />
        <Routes>
          <Route path="/" element={<Landing />} />
          <Route path="/signin" element={<GuestOnly><SignIn /></GuestOnly>} />
          <Route path="/signup" element={<GuestOnly><SignUp /></GuestOnly>} />
          <Route path="/forgot" element={<GuestOnly><ForgotPassword /></GuestOnly>} />
          <Route path="/reset" element={<ResetPassword />} />
          <Route path="/share/:token" element={<Share />} />
          <Route path="*" element={
            <RequireAuth>
            <AppShell>
              <Routes>
                <Route path="/tower" element={<ControlTower />} />
                <Route path="/calls/:id" element={<CallDetailPage />} />
                <Route path="/berths" element={<BerthPlanner />} />
                <Route path="/whatif" element={<WhatIf />} />
                <Route path="/alerts" element={<Alerts />} />
                <Route path="/settings" element={<PortSettings />} />
                <Route path="/profile" element={<Profile />} />
                <Route path="*" element={<Navigate to="/tower" replace />} />
              </Routes>
            </AppShell>
            </RequireAuth>
          } />
        </Routes>
      </TourProvider>
    </Theme>
  )
}
