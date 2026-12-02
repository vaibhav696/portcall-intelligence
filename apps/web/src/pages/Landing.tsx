import { useNavigate } from 'react-router-dom'
import { Button, Tag, Theme } from '@carbon/react'
import { ArrowRight, Dashboard, Launch, ChartLine, CheckmarkOutline, Location } from '@carbon/icons-react'
import { useTour } from '../components/Tour'
import { DEMO } from '../api/client'
import { Mark } from '../components/Mark'
import { useAuth } from '../lib/auth'
import { AUTH } from '../lib/supabase'

const REPO = 'https://github.com/vaibhav696/portcall-intelligence'
const BASE = import.meta.env.BASE_URL


const STEPS = [
  { icon: Location, title: 'Read', text: 'Arrival notices by phone, email, radio or WhatsApp, live AIS positions, and the berth plan, whether it lives in a spreadsheet or a port system.' },
  { icon: ChartLine, title: 'Predict', text: 'Arrival at the pilot station, when each berth will really be free, and which plans are about to collide, hours before the ship arrives.' },
  { icon: CheckmarkOutline, title: 'Decide', text: 'Ranked options that fit the ship, and a what-if simulator to test a change first. The Port Authority accepts one, and the agent, marine and terminal are told at once.' },
]

const SHOTS = [
  { src: 'shots/call.png', title: 'Every flag explained', text: 'Why a call is at risk, how its ETA has moved, what is still open on its readiness checklist, everything said about it, and the options.' },
  { src: 'shots/berths.png', title: 'The berth day at a glance', text: 'Who is on which berth and when, typed in, imported from Excel or read from a port system, with every collision marked.' },
  { src: 'shots/whatif.png', title: 'What happens if…?', text: 'Move an arrival or a berth release, or close a berth, and see the knock-on waiting, conflicts and new options before anything changes.' },
]

const SOURCES = ['Phone, VHF, email, WhatsApp', 'Excel berth plans', 'AIS feed', 'Port and terminal systems (optional)', 'Maritime Single Window (optional)']
const STACK = ['Python · FastAPI', 'PostgreSQL + PostGIS', 'pyais', 'React · TypeScript', 'IBM Carbon', 'MapLibre']

export default function Landing() {
  const navigate = useNavigate()
  const { start } = useTour()
  const { session } = useAuth()
  return (
    <div className="pc-landing">
      <Theme theme="g100" as="header" className="pc-landing__bar">
        <span className="pc-mark"><Mark size={22} /> PortCall Intelligence</span>
        <nav>
          {AUTH && !session && <button type="button" onClick={() => navigate('/signin')}>Sign in</button>}
          <button type="button" onClick={() => navigate(AUTH && !session ? '/signup' : '/tower')}>{AUTH && !session ? 'Create an account' : 'Open the app'}</button>
          <a href={REPO} target="_blank" rel="noreferrer">GitHub <Launch size={14} /></a>
        </nav>
      </Theme>

      <Theme theme="g100" as="section" className="pc-hero">
        <div className="pc-hero__text">
          <Tag type="cool-gray" size="sm">Predictive port call optimisation</Tag>
          <h1>See the berth problem before the ship reaches the anchorage.</h1>
          <p>
            One shared, live record of every port call. What the agent, master or pilot says on the phone or radio is written down once,
            the berth plan is checked against it, and everyone hears about a change at the same time. No port systems needed to start.
          </p>
          <div className="pc-hero__cta">
            <Button renderIcon={ArrowRight} onClick={start}>Take the 2-minute tour</Button>
            <Button kind="tertiary" renderIcon={Dashboard} onClick={() => navigate('/tower')}>Open the control tower</Button>
          </div>
          {DEMO && <p className="pc-hero__note">Runs entirely in your browser with sample data. No sign-in.</p>}
        </div>
        <div className="pc-hero__shot">
          <img src={`${BASE}shots/tower.png`} alt="The Port Call Control Tower: summary numbers, a live map of approaching vessels and the calls that need attention" />
        </div>
      </Theme>

      <section className="pc-band">
        <div className="pc-stats">
          <div><strong>13,000+</strong><span>vessel calls at Omani seaports and terminals in 2025</span></div>
          <div><strong>+27.9%</strong><span>growth in vessel calls, January to August 2026, year on year</span></div>
          <div><strong>4 parties</strong><span>hold the pieces of every port call: the agent, the port, the terminal and the marine team</span></div>
        </div>
        <p className="pc-source">Vessel call figures: Oman Ministry of Transport, Communications and Information Technology.</p>
      </section>

      <section className="pc-section">
        <h2>How it works</h2>
        <div className="pc-steps-3">
          {STEPS.map(({ icon: Icon, title, text }, n) => (
            <div key={title}>
              <span className="pc-step-n">{n + 1}</span>
              <Icon size={24} />
              <h3>{title}</h3>
              <p>{text}</p>
            </div>
          ))}
        </div>
      </section>

      <section className="pc-section">
        <h2>Inside the product</h2>
        <div className="pc-shots">
          {SHOTS.map((s) => (
            <figure key={s.src}>
              <img src={`${BASE}${s.src}`} alt={s.title} loading="lazy" />
              <figcaption><strong>{s.title}</strong> {s.text}</figcaption>
            </figure>
          ))}
        </div>
      </section>

      <section className="pc-section">
        <h2>Starts where the port is today</h2>
        <div className="pc-arch">
          <div className="pc-arch__col">
            <span className="pc-arch__label">How information arrives</span>
            {SOURCES.map((s) => <span key={s} className="pc-arch__chip">{s}</span>)}
          </div>
          <ArrowRight size={24} className="pc-arch__arrow" />
          <div className="pc-arch__core">
            <span className="pc-arch__label">PortCall Intelligence</span>
            <strong>ETA · berth availability · conflicts · options · alerts</strong>
            <span>Works from day one with phone calls and spreadsheets. Port systems and a Single Window plug in when the port has them.</span>
          </div>
          <ArrowRight size={24} className="pc-arch__arrow" />
          <div className="pc-arch__col">
            <span className="pc-arch__label">Users</span>
            {['Port Authority', 'Marine Department', 'Terminal Operator', 'Shipping Agent'].map((s) => <span key={s} className="pc-arch__chip">{s}</span>)}
          </div>
        </div>
        <div className="pc-stack-chips">{STACK.map((s) => <Tag key={s} type="outline" size="md">{s}</Tag>)}</div>
      </section>

      <section className="pc-cta-band">
        <h2>Watch one conflict get solved.</h2>
        <p>A vessel on time, a berth that isn’t. Two minutes, eleven steps.</p>
        <Button renderIcon={ArrowRight} onClick={start}>Start the tour</Button>
      </section>

      <footer className="pc-landing__foot">
        <span>Prototype with sample data. External integrations are proposed requirements, not live connections.</span>
        <a href={REPO} target="_blank" rel="noreferrer">Source on GitHub</a>
      </footer>
    </div>
  )
}
