# Compio — Landing Page + PWA on One Origin: Requirements

## 1. Goal

Serve the marketing website (`apps/website`) at `https://compio.app/` and move the Compio app (`apps/pwa`) to `https://compio.app/app/`, on the same origin, so that:

- Browser visitors to `compio.app` see the landing page.
- The installed PWA always opens the app, never the landing page.
- Existing installs keep working: they don't need to reinstall, and their locally stored documents are kept.
- Existing document links (`https://compio.app/#doc=…`) keep opening the document.

**Only deployment changes.** The workspaces stay separate: `apps/website` and `apps/pwa` keep their own builds and their own `dist/`, and neither imports or copies anything from the other. They are combined only by a deploy step at the repository root (§3).

**Out of scope:**
- Moving the app to a separate origin (e.g. `run.compio.app`). That would orphan existing installs and their per-origin storage (IndexedDB `compio-documents`, localStorage, Cache Storage).
- Install UI on the landing page (Install button, iOS instructions, service-worker registration from the landing page). The landing page links to `/app/`, and the app's existing install prompt (`apps/pwa/src/pwa/install-prompt.ts`) handles installing. This can be revisited later.

## 2. Current state (recorded before the switch)

| Item | Current value |
|---|---|
| Hosting | Cloudflare **Workers** with static assets (not Pages). Worker `compio-app`, config `apps/pwa/wrangler.jsonc`, deployed by `npm run deploy` → `wrangler deploy` in `apps/pwa`. `@cloudflare/vite-plugin` is in the Vite config. |
| Not-found handling | `assets.not_found_handling: "single-page-application"` |
| Website deploy | None. `apps/website` builds (`astro build`, static output) but isn't deployed. Its links to the app use `APP_URL = 'https://compio.app'` (`apps/website/src/site.ts`). |
| App base | `base: './'` (relative) |
| Manifest URL | `/manifest.webmanifest` |
| Manifest `id` | not set, so the effective id is the resolved `start_url`, `https://compio.app/` |
| `start_url` / `scope` | `./` / `./`, which resolve to `/` / `/` |
| Service worker | `/sw.js`, scope `/`, `vite-plugin-pwa` `generateSW`, `registerType: 'autoUpdate'`, registered by `registerSW({ immediate: true })` in `apps/pwa/src/main.ts` |
| Precache | `**/*.{js,css,html,ico,svg,png,webp,woff2}` (all app output, including `index.html` as the navigation fallback for **every** URL on the origin) |
| Runtime cache | `frankfurter-rates-v2` (NetworkFirst, `api.frankfurter.dev/v2/rates`) |
| Routing in the app | No path routes. The open document is in the hash: `#doc=<id>` (`apps/pwa/src/documents/doc-routing.ts`). |
| Root-level public files | `favicon.ico`, versioned favicons and icons (`*.v3`–`*.v6`), `og-image.png`, `icons/*` |
| Website pages | `/`, `/docs`, `/privacy`, `/terms` (`_prices` is hidden) |

**R2.1** Check these values against production before the switch (DevTools → Application) and fix this table if they differ.

## 3. URL layout

| URL | Content | Built by |
|---|---|---|
| `/`, `/docs`, `/privacy`, `/terms`, `/_astro/*` | Website | `apps/website` (Astro) |
| `/app/`, `/app/*` | Compio app | `apps/pwa` (Vite, `base: '/app/'`) |
| `/sw.js` | Service worker, scope `/` (same URL as today) | `apps/pwa`, moved to the root by the deploy step |
| `/manifest.webmanifest` | Web app manifest (same URL as today) | `apps/pwa`, moved to the root by the deploy step |

## 4. Build and deploy

- **R4.1** Each workspace builds independently into its own folder, exactly as today:
  - `apps/website` → `apps/website/dist/`
  - `apps/pwa` → `apps/pwa/dist/`, built with `base: '/app/'`
- **R4.2** A new root-level `deploy/` folder owns everything that combines them. Neither app references it.
  ```
  deploy/
    wrangler.jsonc      ← the only Worker config (name stays "compio-app")
    _headers
    assemble.mjs        ← builds deploy/dist from the two app outputs
    dist/               ← generated, git-ignored
  ```
- **R4.3** `deploy/assemble.mjs`:
  1. clears `deploy/dist/`;
  2. copies `apps/website/dist/**` → `deploy/dist/`;
  3. copies `apps/pwa/dist/**` → `deploy/dist/app/`;
  4. moves `deploy/dist/app/sw.js` → `deploy/dist/sw.js` and `deploy/dist/app/manifest.webmanifest` → `deploy/dist/manifest.webmanifest` (allowed because all URLs inside them are absolute, see R6.2 and R8.3);
  5. copies `deploy/_headers` → `deploy/dist/_headers`;
  6. fails if a path exists in both outputs (e.g. the website emits something under `app/`, or at `/sw.js` or `/manifest.webmanifest`).
- **R4.4** `deploy/wrangler.jsonc`:
  ```jsonc
  {
    "name": "compio-app",            // same Worker, so the compio.app domain binding stays
    "compatibility_date": "2026-06-17",
    "assets": {
      "directory": "./dist",
      "not_found_handling": "404-page"
    }
  }
  ```
  `single-page-application` must not be used: it would answer every unknown URL with the **landing** `index.html`. The app has no path routes, so it needs no SPA fallback.
- **R4.5** Root scripts:
  - `build`: unchanged (builds all workspaces).
  - `deploy`: `npm run build && node deploy/assemble.mjs && wrangler deploy --config deploy/wrangler.jsonc`
  - `preview`: `npm run build && node deploy/assemble.mjs && wrangler dev --config deploy/wrangler.jsonc` (the only way to test the combined site locally)
- **R4.6** Remove `apps/pwa/wrangler.jsonc`, the `deploy` and `preview` scripts in `apps/pwa`, and `@cloudflare/vite-plugin` (`cloudflare()`) from `apps/pwa/vite.config.ts`. `wrangler` becomes a root dev dependency.
- **R4.7** The website build must not include any PWA or service-worker integration (e.g. no `@vite-pwa/astro`). The origin has exactly one service worker.

## 5. Ownership and cross-workspace contract

- **R5.1** `apps/pwa` owns the PWA: the manifest, the service worker, the precache contents and the in-app install prompt.
- **R5.2** `apps/website` only knows these fixed URLs, defined as constants in `apps/website/src/site.ts`:
  - `APP_URL = '/app/'` (replaces `'https://compio.app'`)
  - `MANIFEST_URL = '/manifest.webmanifest'`
  
  It uses them to link to the app, link the manifest and apple-touch-icon, and forward to the app (§7). It doesn't import or copy files from `apps/pwa`.
- **R5.3** `deploy/` owns how the two outputs are combined, the response headers and the Worker config.
- **R5.4** The website ships its own `favicon.ico` / `favicon.svg` / `apple-touch-icon` in `apps/website/public/`. Today these root URLs come from the app; after the switch the app's copies live under `/app/`.

## 6. Web app manifest

- **R6.1** Set `id: '/'` explicitly. This is the current effective id (R2), so installed apps keep their identity. Changing `id`, or leaving it unset while changing `start_url`, creates a different app in the browser's eyes.
- **R6.2** Manifest fields in `apps/pwa/vite.config.ts` (all absolute, so they don't depend on where the file is served):
  ```ts
  id: '/',
  start_url: '/app/',
  scope: '/app/',
  display: 'standalone',
  icons: [{ src: '/app/pwa-192x192.v6.png', … }, …]   // absolute /app/… icon paths
  ```
- **R6.2a** `scope` is `/app/`, not `/`: an installed app keeps every in-scope link in an app window, and the web has no API to open one in the browser. With scope `/app/`, links from the app to website pages (`/docs/`, `/?landing`) open in the browser, and Chrome doesn't offer "Open in app" on the landing page. The service worker's scope stays `/` (R8.2); the manifest scope is independent of it. Existing Chrome/Android installs pick up the new scope with the manifest update (same `id`); iOS installs keep their saved scope `/`, and the forward in §7 covers them.
- **R6.3** The manifest is served at `/manifest.webmanifest`, the same URL as today, so existing installs find it during update checks. No second copy is needed.
- **R6.4** The app's `index.html` and the website's layout both have `<link rel="manifest" href="/manifest.webmanifest">`. In `apps/pwa`, `vite-plugin-pwa` injects `/app/manifest.webmanifest` (`base` + filename) by default. Rewrite that `href` in the existing `transformIndexHtml` plugin in `vite.config.ts`.

## 7. Forwarding from the landing page to the app

- **R7.1** `/` sends visitors to `/app/` before anything is painted when either:
  - it runs as an installed app (older installs, especially iOS, still have `/` as their saved start URL), or
  - the URL has a document hash (`#doc=…`), in any display mode, so old shared and saved links keep opening the document.
- **R7.2** The forward keeps the hash: `location.replace('/app/' + location.hash)`.
- **R7.3** Implement it as a plain inline script at the very top of `<head>` in `apps/website/src/layouts/BaseLayout.astro` (or only on `index.astro`), before any stylesheet, including the inline `@layer` style. It must be `is:inline` so it isn't bundled or deferred:
  ```astro
  <script is:inline>
    (function () {
      var modes = ['standalone', 'fullscreen', 'minimal-ui', 'window-controls-overlay', 'tabbed'];
      var inApp = navigator.standalone === true ||
        modes.some(function (m) { return matchMedia('(display-mode: ' + m + ')').matches; });
      var hasDoc = location.hash.indexOf('#doc=') === 0;
      var bypass = /[?&]landing\b/.test(location.search);
      if (location.pathname === '/' && !bypass && (inApp || hasDoc)) {
        location.replace('/app/' + location.hash);
      }
    })();
  </script>
  ```
- **R7.4** The check lists the app display modes explicitly. It must not test for "not `browser`": on a browser that doesn't support the `display-mode` query, that would send every visitor to the app.
- **R7.5** `/?landing` bypasses the forward, so the app can link to the landing page on purpose (e.g. "About Compio").
- **R7.6** Links in the app that mean "home" point to `/app/`, not `/`.

**Expected behaviour (not defects):** the landing page shows when the user deliberately opens `/` in a browser tab without a document hash ("Open in Chrome", tab mode on desktop), or when an iOS Home Screen bookmark was added without "Open as Web App".

## 8. Service worker

- **R8.1** Switch `vite-plugin-pwa` to `strategies: 'injectManifest'` with a source worker in `apps/pwa/src/sw.ts`. `generateSW` can't express the `/` route in R8.5.
- **R8.2** The worker is served at `/sw.js` with scope `/`, the same URL and scope as today. Browsers treat the new worker as an ordinary update of the existing registration: no kill-switch, no `Service-Worker-Allowed` header. The precache cleanup (`cleanupOutdatedCaches()`) removes the old precache.
- **R8.3** Precache URLs are absolute (`/app/…`), so the worker file can move from `dist/app/sw.js` to `/sw.js` (R4.3). Use `injectManifest.modifyURLPrefix: { '': '/app/' }` or an equivalent `manifestTransforms`.
- **R8.4** The precache contains only app build output (`/app/**`). No website HTML, CSS, images or fonts are cached.
- **R8.5** Request handling:
  - Navigation to `/app/` or `/app/*`: serve the precached `/app/index.html`.
  - Navigation to `/`: network first. When offline, serve the precached `/app/index.html`.
  - Keep the `frankfurter-rates-v2` runtime cache unchanged (same name, strategy and options).
  - Every other URL (`/docs`, `/privacy`, `/terms`, `/_astro/*`, …): not handled by the worker.
  ```ts
  import { precacheAndRoute, cleanupOutdatedCaches, createHandlerBoundToURL, matchPrecache } from 'workbox-precaching';
  import { registerRoute, NavigationRoute } from 'workbox-routing';
  import { clientsClaim } from 'workbox-core';

  declare const self: ServiceWorkerGlobalScope;

  self.skipWaiting();   // matches today's registerType: 'autoUpdate'
  clientsClaim();
  cleanupOutdatedCaches();
  precacheAndRoute(self.__WB_MANIFEST);

  registerRoute(new NavigationRoute(
    createHandlerBoundToURL('/app/index.html'),
    { allowlist: [/^\/app(\/|$)/] }
  ));

  registerRoute(
    ({ request, url }) => request.mode === 'navigate' && url.pathname === '/',
    async ({ request }) => {
      try {
        return await fetch(request);
      } catch {
        return (await matchPrecache('/app/index.html')) ?? Response.error();
      }
    }
  );

  // + the existing frankfurter-rates-v2 NetworkFirst route
  ```
- **R8.6** The app registers the worker itself, with an explicit URL and scope, instead of the `${base}sw.js` default:
  ```ts
  new Workbox('/sw.js', { scope: '/' }).register()   // workbox-window, already a dependency
  ```
  Disable `vite-plugin-pwa`'s own registration (`injectRegister: false`) so there is a single registration path.
- **R8.7** The app must work when its shell is served at `/` (offline fallback). On startup, before reading the document hash, if `location.pathname` doesn't start with `/app/`, the app calls `history.replaceState(null, '', '/app/' + location.hash)`.

## 9. Response headers

**R9.1** `deploy/_headers`:
```
/sw.js
  Cache-Control: no-cache
/manifest.webmanifest
  Cache-Control: no-cache
```
Workers static assets support `_headers` in the assets directory. No `_redirects` file is needed (R4.4).

## 10. App `index.html` metadata

- **R10.1** Root-relative asset URLs in `apps/pwa/index.html` (`/icons/*.svg` in the install templates) become base-aware (`./icons/…` or `import.meta.env.BASE_URL`). Otherwise they resolve to `/icons/…`, which the website doesn't serve.
- **R10.2** The website owns the origin's SEO and social metadata. In the app's `index.html`, point `canonical` and `og:url` to `https://compio.app/` (the landing page) and `og:image` to `/app/og-image.png`, or remove them.

## 11. Migrating existing installs

- **R11.1** Same origin, so existing IndexedDB (`compio-documents`), localStorage (theme, palette, `installation`) and Cache Storage stay available to the app at `/app/`. No data migration is needed.
- **R11.2** Update path for an existing install (Android/desktop):
  1. A launch opens `/`. The old worker answers it from its precache (the old app) and checks `/sw.js` for updates.
  2. The new worker installs, calls `skipWaiting`, claims clients and removes the old precache. The old app's `registerSW` (`autoUpdate`) reloads the page.
  3. After the reload, `/` comes from the network (landing page). The forward (§7) sends the launch to `/app/`, keeping the hash.
  4. The browser re-reads `/manifest.webmanifest` and updates the install's `start_url` to `/app/` (same `id`, so it is the same app).
- **R11.3** iOS doesn't re-read the manifest, so its saved start URL stays `/`. The forward in §7 covers this permanently.

## 12. Acceptance criteria

| # | Scenario | Expected |
|---|---|---|
| A1 | Visit `compio.app` in a desktop browser (fresh profile) | Landing page; no service worker registered |
| A2 | Click "Open Compio" on the landing page | `/app/` opens; the worker registers (`/sw.js`, scope `/`) |
| A3 | Install from `/app/` (Chrome desktop / Android) | App installs; launch opens `/app/` |
| A4 | Add to Home Screen from `/app/` (iOS, web-app mode on) | Launch opens the app without the landing page flashing |
| A5 | Existing install (from before the change) on Android/desktop, online | Opens the app; documents still present; after the update, `start_url` is `/app/` |
| A6 | Existing install on iOS (start URL `/`), online | Forwarded to `/app/` with no visible landing flash; documents still present |
| A7 | Any install, launched offline | App opens from cache, including launches that start at `/` |
| A8 | Visit `/` in a browser tab after installing (online) | Landing page, not the app |
| A9 | Visit `/?landing` inside the installed app | Landing page |
| A10 | Open an old link `compio.app/#doc=<id>` in a browser tab | Forwarded to `/app/#doc=<id>`; that document opens |
| A11 | Visit `/docs`, `/privacy`, `/terms` after installing | Website pages, from the network (not the app shell) |
| A12 | Visit an unknown URL (e.g. `/nope`, `/app/nope.js`) | 404 page, not the landing page or the app |
| A13 | Inspect Cache Storage after install | Only `/app/**` precache plus `frankfurter-rates-v2`; no website assets; no old precache |
| A14 | Inspect service workers for the origin | Exactly one registration: scope `/`, script `/sw.js` |
| A15 | `npm run build` and `npm run lint` | Pass; no workspace imports another workspace's source or build output |

Test on at least Chrome desktop (window and tab modes), Chrome Android, and iOS Safari (Home Screen web app).
