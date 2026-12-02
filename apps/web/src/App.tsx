import { Navigate, Route, Routes } from 'react-router-dom'
import { TourProvider } from './components/Tour'
import Landing from './pages/Landing'
import { Theme } from '@carbon/react'
import { AppShell } from './components/AppShell'
import { useSession } from './lib/session'
import ControlTower from './pages/ControlTower'
import CallDetailPage from './pages/CallDetail'
import BerthPlanner from './pages/BerthPlanner'
import Alerts from './pages/Alerts'
import PortSettings from './pages/PortSettings'
import WhatIf from './pages/WhatIf'

export default function App() {
  const { dark } = useSession()
  return (
    <Theme theme={dark ? 'g100' : 'g10'} style={{ minHeight: '100vh', background: 'var(--cds-background)' }}>
      <TourProvider>
        <Routes>
          <Route path="/" element={<Landing />} />
          <Route path="*" element={
            <AppShell>
              <Routes>
                <Route path="/tower" element={<ControlTower />} />
                <Route path="/calls/:id" element={<CallDetailPage />} />
                <Route path="/berths" element={<BerthPlanner />} />
                <Route path="/whatif" element={<WhatIf />} />
                <Route path="/alerts" element={<Alerts />} />
                <Route path="/settings" element={<PortSettings />} />
                <Route path="*" element={<Navigate to="/tower" replace />} />
              </Routes>
            </AppShell>
          } />
        </Routes>
      </TourProvider>
    </Theme>
  )
}
