import type { SupabaseClient } from '@supabase/supabase-js'
import { supabaseConfigured } from '../api/client'

let client: SupabaseClient | null = null
let pending: Promise<SupabaseClient | null> | null = null

/** Loads the Supabase browser client only when the project URL and anon key are set. */
export function getSupabase(): Promise<SupabaseClient | null> {
  if (!supabaseConfigured()) return Promise.resolve(null)
  if (client) return Promise.resolve(client)
  if (!pending) {
    pending = import('@supabase/supabase-js').then(({ createClient }) => {
      client = createClient(import.meta.env.VITE_SUPABASE_URL ?? '', import.meta.env.VITE_SUPABASE_ANON_KEY ?? '', {
        auth: {
          persistSession: true,
          autoRefreshToken: true,
          detectSessionInUrl: true,
        },
      })
      return client
    })
  }
  return pending
}
