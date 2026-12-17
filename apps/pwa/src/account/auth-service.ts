import type { Session, SupabaseClient } from '@supabase/supabase-js'
import { authRedirectUrl, saveReturnHash, type AuthCallback } from './auth-callback'

export type AuthUser = {
  id: string
  email: string | null
  name: string | null
  avatarUrl: string | null
}

export type AuthState =
  /** Supabase isn't configured in this build: no account UI. */
  | { status: 'unavailable' }
  | { status: 'loading' }
  | { status: 'signed-out'; error?: string }
  | { status: 'signed-in'; user: AuthUser }

export type AuthListener = (state: AuthState) => void

/** Where supabase-js keeps the session in localStorage. */
const STORAGE_KEY = 'compio-auth'

const SUPABASE_URL = projectUrl(import.meta.env.VITE_SUPABASE_URL)
const SUPABASE_KEY = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY

/**
 * supabase-js wants the project URL (`https://<ref>.supabase.co`). The
 * dashboard also shows endpoint URLs such as `…/rest/v1/`; with one of those,
 * sign-in would go to `…/rest/v1/auth/v1/authorize` and fail. Keep the origin.
 */
function projectUrl(value: string | undefined): string | undefined {
  if (!value) return undefined
  try {
    return new URL(value).origin
  } catch {
    return undefined
  }
}

function hasStoredSession(): boolean {
  try {
    return localStorage.getItem(STORAGE_KEY) !== null
  } catch {
    return false
  }
}

function stringOrNull(value: unknown): string | null {
  return typeof value === 'string' && value.length > 0 ? value : null
}

function toAuthUser(session: Session): AuthUser {
  const { user } = session
  const meta = user.user_metadata as Record<string, unknown>
  return {
    id: user.id,
    email: user.email ?? null,
    name: stringOrNull(meta.full_name) ?? stringOrNull(meta.name),
    avatarUrl: stringOrNull(meta.avatar_url) ?? stringOrNull(meta.picture),
  }
}

/**
 * Google sign-in through Supabase Auth. supabase-js is loaded only when it is
 * needed: when the user signs in, comes back from signing in, or already has a
 * session on this device.
 */
export class AuthService {
  private state: AuthState
  private readonly listeners = new Set<AuthListener>()
  private clientPromise: Promise<SupabaseClient> | null = null

  constructor() {
    this.state = SUPABASE_URL && SUPABASE_KEY ? { status: 'loading' } : { status: 'unavailable' }
  }

  get current(): AuthState {
    return this.state
  }

  subscribe(listener: AuthListener): () => void {
    this.listeners.add(listener)
    listener(this.state)
    return () => this.listeners.delete(listener)
  }

  /** Restores the session, or completes a sign-in callback (see consumeAuthCallback). */
  async initialize(callback: AuthCallback | null): Promise<void> {
    if (this.state.status === 'unavailable') return

    if (callback?.kind === 'error') {
      this.setState({ status: 'signed-out', error: callback.message })
      return
    }
    if (!callback && !hasStoredSession()) {
      this.setState({ status: 'signed-out' })
      return
    }

    try {
      const client = await this.client()
      if (callback?.kind === 'code') {
        const { data, error } = await client.auth.exchangeCodeForSession(callback.code)
        if (error) throw error
        this.setState({ status: 'signed-in', user: toAuthUser(data.session) })
        return
      }
      const { data } = await client.auth.getSession()
      this.setState(
        data.session ? { status: 'signed-in', user: toAuthUser(data.session) } : { status: 'signed-out' },
      )
    } catch (error) {
      this.setState({ status: 'signed-out', error: errorMessage(error) })
    }
  }

  /** Leaves the app for Google's sign-in page; it comes back to authRedirectUrl(). */
  async signInWithGoogle(): Promise<void> {
    try {
      const client = await this.client()
      saveReturnHash()
      const { error } = await client.auth.signInWithOAuth({
        provider: 'google',
        options: { redirectTo: authRedirectUrl() },
      })
      if (error) throw error
    } catch (error) {
      this.setState({ status: 'signed-out', error: errorMessage(error) })
    }
  }

  async signOut(): Promise<void> {
    const client = await this.client()
    // `local` ends the session on this device only, and works offline.
    await client.auth.signOut({ scope: 'local' })
    this.setState({ status: 'signed-out' })
  }

  /** The Supabase client, loading supabase-js if needed. */
  getClient(): Promise<SupabaseClient> {
    return this.client()
  }

  private client(): Promise<SupabaseClient> {
    if (!this.clientPromise) {
      const promise = this.createClient()
      this.clientPromise = promise
      promise.catch(() => {
        // Let a later attempt retry the chunk download (e.g. after going online).
        if (this.clientPromise === promise) this.clientPromise = null
      })
    }
    return this.clientPromise
  }

  private async createClient(): Promise<SupabaseClient> {
    const { createClient } = await import('@supabase/supabase-js')
    const client = createClient(SUPABASE_URL!, SUPABASE_KEY!, {
      auth: {
        flowType: 'pkce',
        storageKey: STORAGE_KEY,
        persistSession: true,
        autoRefreshToken: true,
        // The callback is handled by initialize(), after the URL was cleaned up.
        detectSessionInUrl: false,
      },
    })
    client.auth.onAuthStateChange((event, session) => {
      if (event === 'INITIAL_SESSION') return
      if (session) {
        this.setState({ status: 'signed-in', user: toAuthUser(session) })
      } else if (event === 'SIGNED_OUT') {
        this.setState({ status: 'signed-out' })
      }
    })
    return client
  }

  private setState(state: AuthState): void {
    this.state = state
    for (const listener of this.listeners) listener(state)
  }
}

function errorMessage(error: unknown): string {
  if (error instanceof Error && error.message) return error.message
  return 'Sign-in failed. Please try again.'
}
