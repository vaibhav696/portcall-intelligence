/// <reference types="vite/client" />

interface ImportMetaEnv {
  readonly VITE_DEMO?: string
  readonly VITE_MAP_STYLE?: string
  readonly VITE_MAP_STYLE_DARK?: string
  /** Supabase project URL. With this and the publishable key set, sign-in is required. */
  readonly VITE_SUPABASE_URL?: string
  /** Supabase publishable (anon) key. Public by design; never put the secret or service_role key here. */
  readonly VITE_SUPABASE_PUBLISHABLE_KEY?: string
}
