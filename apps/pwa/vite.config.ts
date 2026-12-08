import { defineConfig } from 'vitest/config'
import { VitePWA } from 'vite-plugin-pwa'

import { APP_DEV_PORT } from '../../scripts/dev-ports'
import { versionedIconAsset } from './icon-assets-version'
import { DEFAULT_PALETTE, MANIFEST_BG, THEME_COLORS } from './src/theme/colors'

const faviconIco = versionedIconAsset('favicon.ico')
const faviconSvg = versionedIconAsset('favicon.svg')
const appleTouchIcon = versionedIconAsset('apple-touch-icon-180x180.png')
const pwa64 = versionedIconAsset('pwa-64x64.png')
const pwa192 = versionedIconAsset('pwa-192x192.png')
const pwa512 = versionedIconAsset('pwa-512x512.png')
const maskableIcon = versionedIconAsset('maskable-icon-512x512.png')

/** Production URL for canonical and Open Graph absolute links. */
const SITE_URL = 'https://compio.app'

/**
 * The app is served at `/app/` on the same origin as the website. The deploy
 * step (`deploy/assemble.mjs`) moves the service worker and the manifest to
 * the origin root, so every URL inside them must be absolute.
 */
const BASE = '/app/'
const MANIFEST_URL = '/manifest.webmanifest'
const appAsset = (name: string) => `${BASE}${name}`

export default defineConfig({
  base: BASE,
  optimizeDeps: {
    exclude: ['@compio/calculator', '@compio/editor', '@compio/web-ui'],
  },
  server: {
    // Listen on all interfaces so devices on the same network can open the
    // dev server by this machine's IP address.
    host: true,
    // The website's dev server proxies `/app/` to this port; open the website's
    // address to use the app (scripts/dev-ports.ts). Fail instead of moving to
    // another port, which the proxy wouldn't know about.
    port: APP_DEV_PORT,
    strictPort: true,
    allowedHosts: ["cramp-shrapnel-encircle.ngrok-free.dev"]
  },
  test: {
    globals: true,
    environment: 'node',
    include: ['src/**/*.spec.ts'],
  },
  css: {
    // https://vite.dev/config/shared-options.html#css-modules
    modules: {
      scopeBehaviour: 'local',
    }
  },
  plugins: [{
    name: 'versioned-icon-assets',
    transformIndexHtml(html) {
      return html
        .replaceAll('__CALCULUS_SITE_URL__', SITE_URL)
        .replaceAll('__APP_BASE__', BASE)
        .replaceAll('__THEME_COLORS__', JSON.stringify(THEME_COLORS))
        .replaceAll('__DEFAULT_PALETTE__', DEFAULT_PALETTE)
        .replaceAll('__MANIFEST_BG__', MANIFEST_BG)
        .replaceAll('favicon.ico', faviconIco)
        .replaceAll('favicon.svg', faviconSvg)
        .replaceAll('apple-touch-icon-180x180.png', appleTouchIcon)
    },
  }, VitePWA({
    strategies: 'injectManifest',
    srcDir: 'src',
    filename: 'sw.ts',
    registerType: 'autoUpdate',
    // The app registers `/sw.js` itself (src/main.ts), with scope `/`.
    injectRegister: false,
    // Public icons are already precached by globPatterns. Entries the plugin
    // adds itself skip manifestTransforms and would be relative to `/sw.js`.
    includeManifestIcons: false,
    manifest: {
      name: 'Compio',
      short_name: 'Compio',
      description: 'A tiny notebook editor for everyday math.',
      theme_color: MANIFEST_BG,
      background_color: MANIFEST_BG,
      // `id` must stay `/`: it was the effective id (resolved start_url) of
      // every install made before the app moved to `/app/`.
      id: '/',
      display: 'standalone',
      orientation: 'portrait-primary',
      start_url: BASE,
      scope: '/',
      icons: [
        {
          src: appAsset(pwa64),
          sizes: '64x64',
          type: 'image/png',
        },
        {
          src: appAsset(pwa192),
          sizes: '192x192',
          type: 'image/png',
        },
        {
          src: appAsset(pwa512),
          sizes: '512x512',
          type: 'image/png',
          purpose: 'any',
        },
        {
          src: appAsset(maskableIcon),
          sizes: '512x512',
          type: 'image/png',
          purpose: 'maskable',
        },
      ],
    },
    injectManifest: {
      globPatterns: ['**/*.{js,css,html,ico,svg,png,webp,woff2}'],
      // Precache URLs are absolute (`/app/…`) so the worker can be served from
      // `/sw.js`. The manifest is served from the root and isn't precached.
      manifestTransforms: [
        (entries) => ({
          manifest: entries
            .filter((entry) => entry.url !== 'manifest.webmanifest')
            .map((entry) => ({ ...entry, url: appAsset(entry.url) })),
          warnings: [],
        }),
      ],
    },
  }), {
    // vite-plugin-pwa injects `${base}manifest.webmanifest`; the deploy step
    // serves the manifest from the origin root instead.
    name: 'root-manifest-link',
    enforce: 'post',
    transformIndexHtml: {
      order: 'post',
      handler: (html) =>
        html.replace(
          /<link rel="manifest" href="[^"]*"/,
          `<link rel="manifest" href="${MANIFEST_URL}"`,
        ),
    },
  }],
})
