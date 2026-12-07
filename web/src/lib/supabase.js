import { createClient } from '@supabase/supabase-js'

// La URL y la clave pública (anon) se inyectan en el build. No son secretas: la seguridad la da RLS.
const url = import.meta.env.VITE_SUPABASE_URL
const key = import.meta.env.VITE_SUPABASE_ANON_KEY

export const configured = Boolean(url && key)
export const supabase = configured ? createClient(url, key) : null

export const fmtLocal = (iso, tz, opts = {}) =>
  new Intl.DateTimeFormat('es-AR', { timeZone: tz, day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false, ...opts }).format(new Date(iso))

export const newKey = () => (crypto.randomUUID ? crypto.randomUUID() : String(Date.now()) + Math.random())
