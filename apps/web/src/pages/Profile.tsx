import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { Button, Form, InlineLoading, InlineNotification, Select, SelectItem, Stack, TextInput } from '@carbon/react'
import { Logout, Save } from '@carbon/icons-react'
import { useAuth, type Profile as P } from '../lib/auth'
import { ROLES } from '../lib/session'
import type { Role } from '../api/types'
import { NewPasswordFields } from './Auth'

function Details({ profile }: { profile: P }) {
  const { saveProfile } = useAuth()
  const [f, setF] = useState({ full_name: profile.full_name, organisation: profile.organisation, role: profile.role })
  const [busy, setBusy] = useState(false)
  const [note, setNote] = useState<{ kind: 'success' | 'error'; text: string } | null>(null)
  const dirty = f.full_name !== profile.full_name || f.organisation !== profile.organisation || f.role !== profile.role

  return (
    <Form onSubmit={async (e) => {
      e.preventDefault()
      setBusy(true)
      setNote(null)
      try {
        await saveProfile({ ...f, full_name: f.full_name.trim(), organisation: f.organisation.trim() })
        setNote({ kind: 'success', text: 'Saved.' })
      } catch (err) {
        setNote({ kind: 'error', text: err instanceof Error ? err.message : 'Could not save. Try again.' })
      } finally {
        setBusy(false)
      }
    }}>
      <Stack gap={6}>
        {note && <InlineNotification kind={note.kind} lowContrast title={note.text} onCloseButtonClick={() => setNote(null)} />}
        <TextInput id="p-email" labelText="Email" value={profile.email} readOnly helperText="Used to sign in." />
        <TextInput id="p-name" labelText="Full name" required maxLength={120} value={f.full_name} onChange={(e) => setF({ ...f, full_name: e.target.value })} />
        <TextInput id="p-org" labelText="Organisation" required maxLength={160} value={f.organisation} onChange={(e) => setF({ ...f, organisation: e.target.value })} />
        <Select id="p-role" labelText="Role" value={f.role} onChange={(e) => setF({ ...f, role: e.target.value as Role })}
          helperText="Decides what you see and what you can do. Switch it to see the other parties’ view.">
          {ROLES.map((r) => <SelectItem key={r.id} value={r.id} text={r.label} />)}
        </Select>
        {busy ? <InlineLoading description="Saving…" /> : <Button type="submit" renderIcon={Save} disabled={!dirty}>Save changes</Button>}
      </Stack>
    </Form>
  )
}

export default function Profile() {
  const { profile, signOut } = useAuth()
  const navigate = useNavigate()
  const [pwSaved, setPwSaved] = useState(false)
  if (!profile) return null
  return (
    <div className="pc-page pc-profile">
      <div className="pc-page__header">
        <div>
          <h1>Your profile</h1>
          <p>{profile.email}</p>
        </div>
        <Button kind="tertiary" renderIcon={Logout} onClick={async () => { await signOut(); navigate('/signin', { replace: true }) }}>Sign out</Button>
      </div>
      <div className="pc-profile__grid">
        <section className="pc-panel">
          <div className="pc-panel__head"><h2>Details</h2></div>
          <div className="pc-panel__body"><Details key={profile.id} profile={profile} /></div>
        </section>
        <section className="pc-panel">
          <div className="pc-panel__head"><h2>Password</h2></div>
          <div className="pc-panel__body">
            {pwSaved && <InlineNotification kind="success" lowContrast title="Password changed." onCloseButtonClick={() => setPwSaved(false)} />}
            <NewPasswordFields submitLabel="Change password" onSaved={() => setPwSaved(true)} />
          </div>
        </section>
      </div>
    </div>
  )
}
