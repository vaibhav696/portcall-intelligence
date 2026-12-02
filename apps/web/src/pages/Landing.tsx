import { useNavigate } from 'react-router-dom'
import { Button, Tag, Theme } from '@carbon/react'
import { ArrowRight, Dashboard, Launch, ChartLine, CheckmarkOutline, Location } from '@carbon/icons-react'
import { useTour } from '../components/Tour'
import { DEMO } from '../api/client'

const REPO = 'https://github.com/vaibhav696/portcall-intelligence'
const BASE = import.meta.env.BASE_URL

function Mark({ size = 28 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 32 32" aria-hidden="true">
      <rect width="32" height="32" rx="9" fill="#EB4A26" />
      <circle cx="16" cy="16" r="8.5" fill="none" stroke="#fff" strokeWidth="2.4" />
      <circle cx="16" cy="16" r="3" fill="#fff" />
      <path d="M16 2.5v5M16 24.5v5M2.5 16h5M24.5 16h5" stroke="#fff" strokeWidth="2.4" strokeLinecap="round" />
    </svg>
  )
}

const STEPS = [
  { icon: Location, title: 'Read', text: 'Approved calls and clearances from MSW/PCS, live AIS positions, the port’s berth plan and the terminal’s cargo progress.' },
  { icon: ChartLine, title: 'Predict', text: 'Arrival at the pilot station, when each berth will really be free, and which plans are about to collide, hours before the ship arrives.' },
  { icon: CheckmarkOutline, title: 'Decide', text: 'Ranked options that fit the ship, and a what-if simulator to test a change first. The Port Authority accepts one, and the agent, marine and terminal are told at once.' },
]

const SHOTS = [
  { src: 'shots/call.png', title: 'Every flag explained', text: 'Why a call is at risk, how its ETA has moved, its clearance status and the options, on one screen.' },
  { src: 'shots/berths.png', title: 'The berth day at a glance', text: 'Confirmed, planned and predicted occupancy, the terminal’s release forecast and every collision.' },
  { src: 'shots/whatif.png', title: 'What happens if…?', text: 'Move an arrival or a berth release, or close a berth, and see the knock-on waiting, conflicts and new options before anything changes.' },
]

const SOURCES = ['MSW / PCS', 'AIS provider', 'Port Management System', 'Terminal Operating System', 'Marine, pilots and tugs', 'Weather and tide']
const STACK = ['Python · FastAPI', 'PostgreSQL + PostGIS', 'pyais', 'React · TypeScript', 'IBM Carbon', 'MapLibre']

export default function Landing() {
  const navigate = useNavigate()
  const { start } = useTour()
  return (
    <div className="pc-landing">
      <Theme theme="g100" as="header" className="pc-landing__bar">
        <span className="pc-mark"><Mark size={22} /> PortCall Intelligence</span>
        <nav>
          <button type="button" onClick={() => navigate('/tower')}>Open the app</button>
          <a href={REPO} target="_blank" rel="noreferrer">GitHub <Launch size={14} /></a>
        </nav>
      </Theme>

      <Theme theme="g100" as="section" className="pc-hero">
        <div className="pc-hero__text">
          <Tag type="cool-gray" size="sm">Predictive port call optimisation</Tag>
          <h1>See the berth problem before the ship reaches the anchorage.</h1>
          <p>
            PortCall Intelligence predicts vessel arrivals, spots berth conflicts hours ahead and gives the Port Authority ranked options.
            It sits on top of the Maritime Single Window and Port Community System, which stay the system of record.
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
        <h2>Fits into the existing platform</h2>
        <div className="pc-arch">
          <div className="pc-arch__col">
            <span className="pc-arch__label">Source systems</span>
            {SOURCES.map((s) => <span key={s} className="pc-arch__chip">{s}</span>)}
          </div>
          <ArrowRight size={24} className="pc-arch__arrow" />
          <div className="pc-arch__core">
            <span className="pc-arch__label">PortCall Intelligence</span>
            <strong>ETA · berth availability · conflicts · options · alerts</strong>
            <span>Reads approved data, never changes MSW/PCS transactions or approvals.</span>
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
        <p>A vessel on time, a berth that isn’t. Two minutes, ten steps.</p>
        <Button renderIcon={ArrowRight} onClick={start}>Start the tour</Button>
      </section>

      <footer className="pc-landing__foot">
        <span>Prototype with sample data. External integrations are proposed requirements, not live connections.</span>
        <a href={REPO} target="_blank" rel="noreferrer">Source on GitHub</a>
      </footer>
    </div>
  )
}
