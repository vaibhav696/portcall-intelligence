import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react'
import { useNavigate } from 'react-router-dom'
import { Button } from '@carbon/react'
import { useSession } from '../lib/session'
import { useAuth } from '../lib/auth'
import { AUTH } from '../lib/supabase'

interface Step { route: string; target: string; title: string; text: string }

// The story a first-time viewer should see: the port today, one conflict, the decision, who hears about it.
const STEPS: Step[] = [
  { route: '/tower', target: '[data-tour="kpis"]', title: 'The port at a glance',
    text: 'Four numbers for Port of Sohar: calls tracked, ETAs that moved, berth conflicts and predicted waiting. They update every few seconds as the demo clock runs.' },
  { route: '/tower', target: '[data-tour="map"]', title: 'Live approach map',
    text: 'Vessel positions from AIS. Each arrow points along the course and is coloured by risk. Click a vessel to open its call.' },
  { route: '/tower', target: '[data-tour="attention"]', title: 'What needs a decision',
    text: 'Calls ranked by risk. MV Sample Meridian will arrive on time, but its planned berth is still busy until 14:00. Calls can come from a system or be added by hand from a phone call.' },
  { route: '/tower', target: '[data-tour="insights"]', title: 'Where the time goes',
    text: 'Predicted waiting per vessel, how full each berth is over the next 24 hours, and how accurate the ETA model has been.' },
  { route: '/calls/3', target: '[data-tour="facts"]', title: 'One call, explained',
    text: 'Reported against predicted arrival, the planned berth and when it will really be free. The red values are the problem.' },
  { route: '/calls/3', target: '[data-tour="options"]', title: 'Ranked options',
    text: 'The engine checked every berth that fits this ship. The recommended option has no wait. Only the Port Authority can accept it. Try it, then press Next.' },
  { route: '/calls/3', target: '[data-tour="activity"]', title: 'Nothing said on the phone is lost',
    text: 'When the master radios a new ETA or the terminal phones a finish time, log it here. The plan recalculates and everyone is told, including people outside the app by SMS, email or WhatsApp.' },
  { route: '/berths', target: '[data-tour="gantt"]', title: 'Berth timeline',
    text: 'Who is on which berth and when. The plan can come from a port system, be imported from Excel or typed in. Hatched: when the terminal expects to finish. Red stripes: a plan that collides.' },
  { route: '/whatif', target: '[data-tour="whatif"]', title: 'Try it before you commit',
    text: 'The what-if simulator re-runs the plan with a change: a late arrival, cargo work finishing early, a berth closed. Pick a ready-made scenario and watch what moves. Nothing here touches the live plan.' },
  { route: '/alerts', target: '[data-tour="alerts"]', title: 'Everyone hears about it',
    text: AUTH
      ? 'Accepting an option alerts the agent, the Marine Department and the terminal. Change your role on your profile page to see each party’s view.'
      : 'Accepting an option alerts the agent, the Marine Department and the terminal. Change “Signed in as” to see each role’s view.' },
  { route: '/settings', target: '[data-tour="integrations"]', title: 'Every port is different',
    text: 'Every kind of information can come by hand or from a system. Switch a system off and the port carries on by phone, email and spreadsheet. Switch to Port of Duqm to see a port that runs that way today.' },
]

const Ctx = createContext<{ start: () => void; active: boolean }>({ start: () => {}, active: false })
export const useTour = () => useContext(Ctx)

export function TourProvider({ children }: { children: ReactNode }) {
  const [i, setI] = useState(-1)
  const [rect, setRect] = useState<DOMRect | null>(null)
  const navigate = useNavigate()
  const { setPort, setRole } = useSession()
  const step = i >= 0 ? STEPS[i] : null

  const { session } = useAuth()
  const start = useCallback(() => {
    // With sign-in on, the tour runs as the signed-in user; visitors are asked to sign up first.
    if (AUTH && !session) { navigate('/signup'); return }
    setPort('OMSOH')
    if (!AUTH) setRole('port_authority')
    setI(0)
  }, [setPort, setRole, session, navigate])
  const close = useCallback(() => { setI(-1); setRect(null) }, [])

  useEffect(() => {
    if (!step) return
    navigate(step.route)
    let scrolled = false
    const id = window.setInterval(() => {
      const el = document.querySelector(step.target)
      if (!el) return
      if (!scrolled) { el.scrollIntoView({ block: 'center', behavior: 'smooth' }); scrolled = true }
      setRect(el.getBoundingClientRect())
    }, 150)
    return () => window.clearInterval(id)
  }, [step, navigate])

  useEffect(() => {
    if (!step) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') close()
      if (e.key === 'ArrowRight') setI((n) => (n < STEPS.length - 1 ? n + 1 : -1))
      if (e.key === 'ArrowLeft') setI((n) => Math.max(0, n - 1))
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [step, close])

  const value = useMemo(() => ({ start, active: i >= 0 }), [start, i])
  const pad = 8
  const cardW = Math.min(360, window.innerWidth - 32)
  let cardTop = 96, cardLeft = 16
  if (rect) {
    const below = rect.bottom + pad + 12
    cardTop = below + 220 < window.innerHeight ? below : Math.max(64, rect.top - pad - 12 - 220)
    cardLeft = Math.min(Math.max(16, rect.left), window.innerWidth - cardW - 16)
  }

  return (
    <Ctx.Provider value={value}>
      {children}
      {step && (
        <div className="pc-tour" role="dialog" aria-modal="false" aria-labelledby="pc-tour-title">
          {rect && <div className="pc-tour__spot" style={{ top: rect.top - pad, left: rect.left - pad, width: rect.width + pad * 2, height: rect.height + pad * 2 }} />}
          <div className="pc-tour__card" style={{ top: cardTop, left: cardLeft, width: cardW }}>
            <p className="pc-tour__count">Step {i + 1} of {STEPS.length}</p>
            <h2 id="pc-tour-title">{step.title}</h2>
            <p>{step.text}</p>
            <div className="pc-tour__actions">
              <Button kind="ghost" size="sm" onClick={close}>End tour</Button>
              <span style={{ flex: 1 }} />
              {i > 0 && <Button kind="secondary" size="sm" onClick={() => setI(i - 1)}>Back</Button>}
              <Button kind="primary" size="sm" onClick={() => (i < STEPS.length - 1 ? setI(i + 1) : close())}>{i < STEPS.length - 1 ? 'Next' : 'Finish'}</Button>
            </div>
          </div>
        </div>
      )}
    </Ctx.Provider>
  )
}
