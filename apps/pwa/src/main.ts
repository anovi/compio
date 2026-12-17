import { Workbox } from 'workbox-window'
import { initializeRatesStore } from '@compio/calculator'
import '@compio/editor/styles.css'
import '@compio/web-ui/styles.css'

import { AccountSync, AuthService, consumeAuthCallback, mountAccountPanel } from './account'
import { mountApp, type AppContext } from './app'
import { mountInstallPromptButton } from './pwa'

const root = document.querySelector<HTMLDivElement>('#editor')
if (!root) {
  throw new Error('#editor missing')
}

// Offline launches that start at `/` get the app shell from the service
// worker. Move the URL to `/app/` (keeping the document hash) before the app
// reads it.
if (!window.location.pathname.startsWith('/app/')) {
  history.replaceState(null, '', `/app/${window.location.hash}`)
}

// Coming back from Google sign-in: clean the URL and restore the document
// hash before the app reads it.
const authCallback = consumeAuthCallback()

// iOS Safari only applies :active (press states in menus and lists) when a
// touch listener exists on the page.
document.addEventListener('touchstart', () => {}, { passive: true })

const ctx = await mountApp(root)

mountAccount(ctx)

// Dev-only colour playground, opt-in: open the app with `?hue` in the URL.
if (import.meta.env.DEV && new URLSearchParams(window.location.search).has('hue')) {
  void import('./dev/hue-slider').then(({ mountHueSlider }) => mountHueSlider())
}

registerServiceWorker()

// Dev-only: show the install bar, which browsers never offer without the
// service worker. Opt-in: open the app with `?install` in the URL.
if (import.meta.env.DEV && new URLSearchParams(window.location.search).has('install')) {
  const { resetInstallStatus, fireFakeInstallPrompt } = await import('./dev/fake-install-prompt')
  resetInstallStatus()
  mountInstallPromptButton()
  fireFakeInstallPrompt()
} else {
  mountInstallPromptButton()
}

void initializeRatesStore()

/** Sign-in (at the bottom of the document drawer) and document sync. */
function mountAccount(ctx: AppContext): void {
  const container = document.querySelector<HTMLElement>('#documents-account')
  if (!container) throw new Error('#documents-account missing')
  const auth = new AuthService()
  const sync = new AccountSync(auth, ctx)
  mountAccountPanel(container, auth, sync)
  void auth.initialize(authCallback)
}

/**
 * Registers the origin's single service worker. It lives at `/sw.js` with
 * scope `/` (the same URL and scope as before the app moved to `/app/`), so
 * existing installs update in place. A new worker takes control right away;
 * reload so the page runs on the new precache.
 */
function registerServiceWorker(): void {
  if (import.meta.env.DEV || !('serviceWorker' in navigator)) return
  const wb = new Workbox('/sw.js', { scope: '/' })
  wb.addEventListener('controlling', (event) => {
    if (event.isUpdate) window.location.reload()
  })
  void wb.register({ immediate: true })
}
