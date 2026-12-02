import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react'
import type { AuthError, Session, User } from '@supabase/supabase-js'
import type { Role } from '../api/types'
import { AUTH, appUrl, supabase } from './supabase'
import { ROLES, useSession } from './session'

export interface Profile {
  id: string
  email: string
  full_name: string
  organisation: string
  role: Role
}

export type ProfileFields = Pick<Profile, 'full_name' | 'organisation' | 'role'>
export interface SignUpInput extends ProfileFields { email: string; password: string }

interface Auth {
  /** False when the app is built without Supabase (open demo). */
  enabled: boolean
  /** True once the stored session and the profile have been loaded. */
  ready: boolean
  session: Session | null
  profile: Profile | null
  /** The user opened a password reset link and must choose a new password. */
  recovering: boolean
  /** The user arrived from an email link (confirmation or reset). */
  fromEmailLink: boolean
  /** Problem with the email link they followed (expired, already used). */
  linkError: string | null
  clearLinkError: () => void
  signIn: (email: string, password: string) => Promise<void>
  signUp: (input: SignUpInput) => Promise<'signed_in' | 'confirm_email'>
  signOut: () => Promise<void>
  sendReset: (email: string) => Promise<void>
  setPassword: (password: string) => Promise<void>
  saveProfile: (fields: ProfileFields) => Promise<void>
}

// Read the email link's result before the Supabase client tidies the URL.
const params = new URLSearchParams(window.location.search)
const FROM_EMAIL_LINK = params.has('code')
const LINK_ERROR = params.get('error_description')

const MESSAGES: [RegExp, string][] = [
  [/invalid login credentials/i, 'That email and password don’t match an account.'],
  [/email not confirmed/i, 'Confirm your email first: open the link we sent you.'],
  [/rate limit|too many/i, 'Too many attempts. Wait a few minutes and try again.'],
  [/user already registered/i, 'There is already an account with this email. Sign in instead.'],
  [/should be different from the old/i, 'Choose a password you have not used here before.'],
  [/password should be at least/i, 'The password is too short.'],
  [/expired|invalid.*(flow|code|token)/i, 'This link has expired or was already used. Ask for a new one.'],
  [/failed to fetch|network/i, 'Could not reach the sign-in service. Check your connection and try again.'],
]

function friendly(error: AuthError | Error | { message: string }): Error {
  const hit = MESSAGES.find(([re]) => re.test(error.message))
  return new Error(hit ? hit[1] : error.message)
}

const validRole = (r: unknown): Role => (ROLES.some((x) => x.id === r) ? (r as Role) : 'shipping_agent')

function fromMetadata(user: User): Profile {
  const meta = user.user_metadata ?? {}
  return {
    id: user.id,
    email: user.email ?? '',
    full_name: meta.full_name ?? user.email?.split('@')[0] ?? '',
    organisation: meta.organisation ?? '',
    role: validRole(meta.role),
  }
}

const Ctx = createContext<Auth | null>(null)

export function AuthProvider({ children }: { children: ReactNode }) {
  const { setRole } = useSession()
  const [session, setSession] = useState<Session | null>(null)
  const [checked, setChecked] = useState(!AUTH)
  const [profile, setProfile] = useState<Profile | null>(null)
  const [profileFor, setProfileFor] = useState<string | null>(null)
  const [recovering, setRecovering] = useState(false)
  const [linkError, setLinkError] = useState<string | null>(LINK_ERROR ? friendly({ message: LINK_ERROR }).message : null)

  useEffect(() => {
    if (!supabase) return
    supabase.auth.getSession().then(({ data }) => {
      setSession(data.session)
      setChecked(true)
      // The code in the URL has been exchanged for a session: drop it from the address bar.
      if (window.location.search) window.history.replaceState(null, '', window.location.pathname + window.location.hash)
    })
    const { data } = supabase.auth.onAuthStateChange((event, next) => {
      // Keep this callback synchronous: Supabase holds a lock while it runs.
      setSession(next)
      if (event === 'PASSWORD_RECOVERY') setRecovering(true)
      if (event === 'SIGNED_OUT') setRecovering(false)
    })
    return () => data.subscription.unsubscribe()
  }, [])

  const user = session?.user ?? null
  useEffect(() => {
    if (!supabase || !user) return
    let live = true
    supabase
      .from('profiles')
      .select('id, email, full_name, organisation, role')
      .eq('id', user.id)
      .maybeSingle()
      .then(({ data }) => {
        if (!live) return
        // Falls back to what was entered at sign-up if the profiles table is not set up yet.
        setProfile(data ? { ...data, role: validRole(data.role) } : fromMetadata(user))
        setProfileFor(user.id)
      })
    return () => { live = false }
  }, [user])

  // The signed-in user's role drives every screen, as the header role picker does in the open demo.
  useEffect(() => { if (profile) setRole(profile.role) }, [profile, setRole])

  const signIn = useCallback(async (email: string, password: string) => {
    const { error } = await supabase!.auth.signInWithPassword({ email, password })
    if (error) throw friendly(error)
  }, [])

  const signUp = useCallback(async ({ email, password, ...fields }: SignUpInput) => {
    const { data, error } = await supabase!.auth.signUp({ email, password, options: { emailRedirectTo: appUrl(), data: fields } })
    if (error) throw friendly(error)
    // With email confirmation on, an address that is already registered comes back with no identities.
    if (data.user && data.user.identities?.length === 0) throw friendly({ message: 'User already registered' })
    return data.session ? 'signed_in' : 'confirm_email'
  }, [])

  const signOut = useCallback(async () => {
    await supabase!.auth.signOut()
    setProfile(null)
    setProfileFor(null)
  }, [])

  const sendReset = useCallback(async (email: string) => {
    const { error } = await supabase!.auth.resetPasswordForEmail(email, { redirectTo: appUrl() })
    if (error) throw friendly(error)
  }, [])

  const setPassword = useCallback(async (password: string) => {
    const { error } = await supabase!.auth.updateUser({ password })
    if (error) throw friendly(error)
    setRecovering(false)
  }, [])

  const saveProfile = useCallback(async (fields: ProfileFields) => {
    if (!user) return
    const { data, error } = await supabase!.from('profiles').update(fields).eq('id', user.id).select('id, email, full_name, organisation, role').maybeSingle()
    if (error || !data) {
      // No profiles table yet: keep the details on the account instead.
      const res = await supabase!.auth.updateUser({ data: fields })
      if (res.error) throw friendly(res.error)
      setProfile({ ...fromMetadata(res.data.user), ...fields })
      return
    }
    setProfile({ ...data, role: validRole(data.role) })
  }, [user])

  const clearLinkError = useCallback(() => setLinkError(null), [])

  const value = useMemo<Auth>(() => ({
    enabled: AUTH,
    ready: checked && (!user || profileFor === user.id),
    session, profile: user ? profile : null, recovering, fromEmailLink: FROM_EMAIL_LINK, linkError,
    clearLinkError, signIn, signUp, signOut, sendReset, setPassword, saveProfile,
  }), [checked, user, profileFor, session, profile, recovering, linkError, clearLinkError, signIn, signUp, signOut, sendReset, setPassword, saveProfile])

  return <Ctx.Provider value={value}>{children}</Ctx.Provider>
}

export function useAuth(): Auth {
  const a = useContext(Ctx)
  if (!a) throw new Error('useAuth outside AuthProvider')
  return a
}

export const roleLabel = (role: Role) => ROLES.find((r) => r.id === role)?.label ?? role
