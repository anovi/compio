import { defineConfig } from 'astro/config'
import { satteri } from '@astrojs/markdown-satteri'
import { stripUserManualResults } from './src/markdown/strip-example-results'
import { APP_DEV_PORT, WEBSITE_DEV_PORT } from '../../scripts/dev-ports'

export default defineConfig({
  output: 'static',
  server: {
    host: true,
    port: WEBSITE_DEV_PORT,
  },
  vite: {
    server: {
      // In development the app's own dev server handles `/app/`, so the landing
      // page and the app share one origin as in production (deploy/assemble.mjs).
      proxy: {
        '/app/': { target: `http://localhost:${APP_DEV_PORT}`, ws: true },
        // Served from the origin root in production as well.
        '/manifest.webmanifest': `http://localhost:${APP_DEV_PORT}`,
      },
    },
  },
  markdown: {
    syntaxHighlight: false,
    processor: satteri({
      mdastPlugins: [stripUserManualResults],
    }),
  },
})
