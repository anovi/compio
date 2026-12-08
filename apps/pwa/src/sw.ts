/// <reference lib="webworker" />
/**
 * Compio service worker. Served at `/sw.js` with scope `/` (the deploy step
 * moves it from `/app/sw.js`), so every URL here is absolute.
 *
 * - `/app/` navigations get the precached app shell.
 * - `/` navigations go to the network (the landing page, which forwards
 *   installed launches to `/app/`); offline they get the app shell.
 * - Website pages and assets are left to the network.
 */
import { CacheableResponsePlugin } from 'workbox-cacheable-response'
import { clientsClaim } from 'workbox-core'
import { ExpirationPlugin } from 'workbox-expiration'
import {
  cleanupOutdatedCaches,
  createHandlerBoundToURL,
  matchPrecache,
  precacheAndRoute,
} from 'workbox-precaching'
import { NavigationRoute, registerRoute } from 'workbox-routing'
import { NetworkFirst } from 'workbox-strategies'

declare const self: ServiceWorkerGlobalScope

const APP_SHELL = '/app/index.html'

// Matches the previous `registerType: 'autoUpdate'` behaviour.
void self.skipWaiting()
clientsClaim()
cleanupOutdatedCaches()
// Only app build output (`/app/…`). vite-plugin-pwa also adds the web app
// manifest, which is served from the root and doesn't need precaching.
precacheAndRoute(self.__WB_MANIFEST.filter((entry) => {
  const url = typeof entry === 'string' ? entry : entry.url
  return url.startsWith('/app/')
}))

registerRoute(
  new NavigationRoute(createHandlerBoundToURL(APP_SHELL), {
    allowlist: [/^\/app(\/|$)/],
  }),
)

registerRoute(
  ({ request, url }) => request.mode === 'navigate' && url.pathname === '/',
  async ({ request }) => {
    try {
      return await fetch(request)
    } catch {
      return (await matchPrecache(APP_SHELL)) ?? Response.error()
    }
  },
)

registerRoute(
  ({ url }) =>
    url.origin === 'https://api.frankfurter.dev' &&
    url.pathname.startsWith('/v2/rates'),
  new NetworkFirst({
    cacheName: 'frankfurter-rates-v2',
    networkTimeoutSeconds: 10,
    plugins: [
      new ExpirationPlugin({
        maxEntries: 40,
        maxAgeSeconds: 60 * 60 * 24 * 30,
      }),
      new CacheableResponsePlugin({ statuses: [0, 200] }),
    ],
  }),
)
