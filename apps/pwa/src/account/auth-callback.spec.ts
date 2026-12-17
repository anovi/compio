import { describe, expect, it } from 'vitest'
import { authRedirectUrl, parseAuthCallback } from './auth-callback'

describe('authRedirectUrl', () => {
  it('points at the app on the given origin', () => {
    expect(authRedirectUrl('https://compio.app')).toBe('https://compio.app/app/?auth=callback')
  })
})

describe('parseAuthCallback', () => {
  it('ignores pages that are not a sign-in callback', () => {
    expect(parseAuthCallback('')).toBeNull()
    expect(parseAuthCallback('?code=abc')).toBeNull()
    expect(parseAuthCallback('?install')).toBeNull()
  })

  it('reads the PKCE code', () => {
    expect(parseAuthCallback('?auth=callback&code=abc-123')).toEqual({ kind: 'code', code: 'abc-123' })
  })

  it('reads the error description', () => {
    expect(
      parseAuthCallback('?auth=callback&error=access_denied&error_description=User+denied+access'),
    ).toEqual({ kind: 'error', message: 'User denied access' })
  })

  it('falls back to the error code, then to a generic message', () => {
    expect(parseAuthCallback('?auth=callback&error=server_error')).toEqual({
      kind: 'error',
      message: 'server_error',
    })
    expect(parseAuthCallback('?auth=callback')).toEqual({
      kind: 'error',
      message: 'Sign-in was cancelled.',
    })
  })
})
