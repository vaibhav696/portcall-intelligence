import { useState, type FormEvent, type ReactNode } from 'react'
import { Link as RouterLink, useLocation, useNavigate } from 'react-router-dom'
import { Button, Form, InlineLoading, InlineNotification, PasswordInput, Select, SelectItem, Stack, TextInput, Theme } from '@carbon/react'
import { ArrowRight, CheckmarkFilled, Email } from '@carbon/icons-react'
import { Mark } from '../components/Mark'
import { useAuth } from '../lib/auth'
import { ROLES } from '../lib/session'
import type { Role } from '../api/types'

const MIN_PASSWORD = 8

const ROLE_HELP: Record<Role, string> = {
  port_authority: 'Sees every call and accepts or rejects berth options.',
  shipping_agent: 'Sees only your agency’s calls and is told when a plan changes.',
  terminal_operator: 'Sees berth plans and release forecasts for the terminal.',
  marine: 'Sees arrivals and the pilot and tug work that follows from them.',
}

function AuthLayout({ title, intro, children }: { title: string; intro?: ReactNode; children: ReactNode }) {
  const navigate = useNavigate()
  return (
    <div className="pc-auth">
      <Theme theme="g100" className="pc-auth__brand">
        <button type="button" className="pc-mark" onClick={() => navigate('/')}><Mark size={24} /> PortCall Intelligence</button>
        <div>
          <h2>See the berth problem before the ship reaches the anchorage.</h2>
          <ul>
            <li><CheckmarkFilled size={16} /> Predicted arrival from live AIS</li>
            <li><CheckmarkFilled size={16} /> Berth conflicts hours ahead</li>
            <li><CheckmarkFilled size={16} /> Ranked options and a what-if simulator</li>
          </ul>
        </div>
        <p className="pc-auth__note">Demo data. Vessel names are samples.</p>
      </Theme>
      <main className="pc-auth__panel" id="main-content">
        <div className="pc-auth__form">
          <h1>{title}</h1>
          {intro && <p className="pc-auth__intro">{intro}</p>}
          {children}
        </div>
      </main>
    </div>
  )
}

function useSubmit() {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const run = (fn: () => Promise<void>) => async (e: FormEvent) => {
    e.preventDefault()
    setBusy(true)
    setError(null)
    try {
      await fn()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Something went wrong. Try again.')
    } finally {
      setBusy(false)
    }
  }
  return { busy, error, run }
}

function Problem({ text, onClose }: { text: string | null; onClose?: () => void }) {
  if (!text) return null
  return <InlineNotification kind="error" lowContrast title={text} hideCloseButton={!onClose} onCloseButtonClick={onClose} />
}

function SubmitButton({ busy, label, busyLabel }: { busy: boolean; label: string; busyLabel: string }) {
  return busy
    ? <InlineLoading description={busyLabel} className="pc-auth__loading" />
    : <Button type="submit" renderIcon={ArrowRight} className="pc-auth__submit">{label}</Button>
}

export function SignIn() {
  const { signIn, linkError, clearLinkError } = useAuth()
  const navigate = useNavigate()
  const from = (useLocation().state as { from?: string } | null)?.from ?? '/tower'
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const { busy, error, run } = useSubmit()
  return (
    <AuthLayout title="Sign in" intro={<>New here? <RouterLink to="/signup">Create an account</RouterLink></>}>
      <Form onSubmit={run(async () => { await signIn(email.trim(), password); navigate(from, { replace: true }) })}>
        <Stack gap={6}>
          <Problem text={linkError} onClose={clearLinkError} />
          <Problem text={error} />
          <TextInput id="email" labelText="Email" type="email" autoComplete="email" required value={email} onChange={(e) => setEmail(e.target.value)} />
          <PasswordInput id="password" labelText="Password" autoComplete="current-password" required value={password} onChange={(e) => setPassword(e.target.value)} />
          <RouterLink to="/forgot" className="pc-auth__aside">Forgot your password?</RouterLink>
          <SubmitButton busy={busy} label="Sign in" busyLabel="Signing in…" />
        </Stack>
      </Form>
    </AuthLayout>
  )
}

export function SignUp() {
  const { signUp } = useAuth()
  const navigate = useNavigate()
  const [f, setF] = useState({ full_name: '', organisation: '', role: '' as Role | '', email: '', password: '' })
  const [sentTo, setSentTo] = useState<string | null>(null)
  const [touched, setTouched] = useState(false)
  const { busy, error, run } = useSubmit()
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) => setF({ ...f, [k]: e.target.value })
  const short = touched && f.password.length > 0 && f.password.length < MIN_PASSWORD

  if (sentTo) {
    return (
      <AuthLayout title="Check your email">
        <div className="pc-auth__sent">
          <Email size={32} />
          <p>We sent a confirmation link to <strong>{sentTo}</strong>. Open it on this device to finish signing up.</p>
          <p className="pc-auth__aside">No email after a few minutes? Check your spam folder, or <button type="button" className="pc-linkbutton" onClick={() => setSentTo(null)}>try again</button>.</p>
          <Button kind="tertiary" onClick={() => navigate('/signin')}>Back to sign in</Button>
        </div>
      </AuthLayout>
    )
  }

  return (
    <AuthLayout title="Create your account" intro={<>Already have one? <RouterLink to="/signin">Sign in</RouterLink></>}>
      <Form onSubmit={run(async () => {
        setTouched(true)
        if (f.password.length < MIN_PASSWORD || !f.role) return
        const result = await signUp({ ...f, role: f.role, email: f.email.trim(), full_name: f.full_name.trim(), organisation: f.organisation.trim() })
        if (result === 'signed_in') navigate('/tower', { replace: true })
        else setSentTo(f.email.trim())
      })}>
        <Stack gap={6}>
          <Problem text={error} />
          <TextInput id="full_name" labelText="Full name" autoComplete="name" required maxLength={120} value={f.full_name} onChange={set('full_name')} />
          <TextInput id="organisation" labelText="Organisation" autoComplete="organization" required maxLength={160} value={f.organisation} onChange={set('organisation')}
            helperText="Your port authority, agency, terminal or department." />
          <Select id="role" labelText="Your role" required value={f.role} onChange={set('role')}
            invalid={touched && !f.role} invalidText="Choose a role."
            helperText={f.role ? ROLE_HELP[f.role] : 'Decides what you see. You can change it later on your profile.'}>
            <SelectItem value="" text="Choose a role" disabled hidden />
            {ROLES.map((r) => <SelectItem key={r.id} value={r.id} text={r.label} />)}
          </Select>
          <TextInput id="email" labelText="Work email" type="email" autoComplete="email" required value={f.email} onChange={set('email')} />
          <PasswordInput id="password" labelText="Password" autoComplete="new-password" required value={f.password} onChange={set('password')}
            helperText={`At least ${MIN_PASSWORD} characters.`} invalid={short} invalidText={`Use at least ${MIN_PASSWORD} characters.`} onBlur={() => setTouched(true)} />
          <SubmitButton busy={busy} label="Create account" busyLabel="Creating your account…" />
        </Stack>
      </Form>
    </AuthLayout>
  )
}

export function ForgotPassword() {
  const { sendReset } = useAuth()
  const [email, setEmail] = useState('')
  const [sent, setSent] = useState(false)
  const { busy, error, run } = useSubmit()
  return (
    <AuthLayout title="Reset your password" intro={<>Remembered it? <RouterLink to="/signin">Sign in</RouterLink></>}>
      {sent ? (
        <div className="pc-auth__sent">
          <Email size={32} />
          <p>If there is an account for <strong>{email}</strong>, we have sent it a link to choose a new password. Open it on this device.</p>
        </div>
      ) : (
        <Form onSubmit={run(async () => { await sendReset(email.trim()); setSent(true) })}>
          <Stack gap={6}>
            <Problem text={error} />
            <TextInput id="email" labelText="Email" type="email" autoComplete="email" required value={email} onChange={(e) => setEmail(e.target.value)} />
            <SubmitButton busy={busy} label="Send reset link" busyLabel="Sending…" />
          </Stack>
        </Form>
      )}
    </AuthLayout>
  )
}

export function NewPasswordFields({ onSaved, submitLabel }: { onSaved: () => void; submitLabel: string }) {
  const { setPassword } = useAuth()
  const [pw, setPw] = useState('')
  const [again, setAgain] = useState('')
  const [touched, setTouched] = useState(false)
  const { busy, error, run } = useSubmit()
  const short = touched && pw.length < MIN_PASSWORD
  const mismatch = touched && again.length > 0 && pw !== again
  return (
    <Form onSubmit={run(async () => {
      setTouched(true)
      if (pw.length < MIN_PASSWORD || pw !== again) return
      await setPassword(pw)
      setPw(''); setAgain(''); setTouched(false)
      onSaved()
    })}>
      <Stack gap={6}>
        <Problem text={error} />
        <PasswordInput id="new-password" labelText="New password" autoComplete="new-password" required value={pw} onChange={(e) => setPw(e.target.value)}
          helperText={`At least ${MIN_PASSWORD} characters.`} invalid={short} invalidText={`Use at least ${MIN_PASSWORD} characters.`} />
        <PasswordInput id="new-password-again" labelText="Type it again" autoComplete="new-password" required value={again} onChange={(e) => setAgain(e.target.value)}
          invalid={mismatch} invalidText="The two passwords are different." />
        <SubmitButton busy={busy} label={submitLabel} busyLabel="Saving…" />
      </Stack>
    </Form>
  )
}

export function ResetPassword() {
  const { session } = useAuth()
  const navigate = useNavigate()
  if (!session) {
    return (
      <AuthLayout title="This link has expired" intro="Password reset links work once and expire after an hour.">
        <Button onClick={() => navigate('/forgot')} renderIcon={ArrowRight}>Send a new link</Button>
      </AuthLayout>
    )
  }
  return (
    <AuthLayout title="Choose a new password" intro={`For ${session.user.email}`}>
      <NewPasswordFields submitLabel="Save and continue" onSaved={() => navigate('/tower', { replace: true })} />
    </AuthLayout>
  )
}
