import { createClient, type SupabaseClient } from '@supabase/supabase-js'

const url = import.meta.env.VITE_SUPABASE_URL
const key = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY

/**
 * Supabase client, or null when the app is built without Supabase settings
 * (the open demo, where anyone can pick a role from the header).
 * PKCE keeps the sign-in code in the query string, which leaves the hash router alone.
 */
export const supabase: SupabaseClient | null =
  url && key ? createClient(url, key, { auth: { flowType: 'pkce', detectSessionInUrl: true, persistSession: true, autoRefreshToken: true } }) : null

export const AUTH = supabase !== null

/** Where Supabase sends people back to after they confirm their email or reset their password. */
export const appUrl = () => `${window.location.origin}${import.meta.env.BASE_URL}`
