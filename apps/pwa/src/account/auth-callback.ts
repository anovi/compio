/**
 * The Google sign-in redirect comes back to `/app/?auth=callback&code=…`
 * (PKCE flow), or with `error` and `error_description` when it failed. The
 * document hash doesn't survive the round trip, so it is kept in
 * sessionStorage while the user is away.
 */

export const AUTH_CALLBACK_PARAM = 'auth'
export const AUTH_CALLBACK_VALUE = 'callback'

const RETURN_HASH_KEY = 'compio-auth-return-hash'

export type AuthCallback =
  | { kind: 'code'; code: string }
  | { kind: 'error'; message: string }

/** Where the identity provider sends the user back to. */
export function authRedirectUrl(origin: string = window.location.origin): string {
  return `${origin}/app/?${AUTH_CALLBACK_PARAM}=${AUTH_CALLBACK_VALUE}`
}

/** Reads the callback parameters, or null when this isn't a sign-in callback. */
export function parseAuthCallback(search: string): AuthCallback | null {
  const params = new URLSearchParams(search)
  if (params.get(AUTH_CALLBACK_PARAM) !== AUTH_CALLBACK_VALUE) return null
  const code = params.get('code')
  if (code) return { kind: 'code', code }
  const message = params.get('error_description') ?? params.get('error') ?? 'Sign-in was cancelled.'
  return { kind: 'error', message }
}

/** Remembers the current document hash before leaving for the sign-in page. */
export function saveReturnHash(hash: string = window.location.hash): void {
  try {
    sessionStorage.setItem(RETURN_HASH_KEY, hash)
  } catch {
    // Private mode or storage disabled: the app opens its last document instead.
  }
}

function takeReturnHash(): string {
  try {
    const hash = sessionStorage.getItem(RETURN_HASH_KEY) ?? ''
    sessionStorage.removeItem(RETURN_HASH_KEY)
    return hash
  } catch {
    return ''
  }
}

/**
 * If the page is a sign-in callback, returns its result and puts the URL back
 * to `/app/` with the document hash the user left from. Must run before the
 * app reads the hash.
 */
export function consumeAuthCallback(): AuthCallback | null {
  const callback = parseAuthCallback(window.location.search)
  if (!callback) return null
  history.replaceState(null, '', `/app/${takeReturnHash()}`)
  return callback
}
