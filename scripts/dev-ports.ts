/**
 * Dev server ports, shared by apps/website/astro.config.ts and
 * apps/pwa/vite.config.ts. The website's dev server proxies `/app/` to the
 * app's, so both must agree on the app's port.
 *
 * `npm run dev` (scripts/dev.mjs) picks free ports and passes them in these
 * variables, so several worktrees can run at once. Without them the defaults
 * below apply.
 */

function portFromEnv(name: string, fallback: number): number {
  const value = Number(process.env[name])
  return Number.isInteger(value) && value > 0 ? value : fallback
}

/** Port of the website's dev server, which also serves the app at `/app/`. */
export const WEBSITE_DEV_PORT = portFromEnv('COMPIO_WEBSITE_PORT', 4321)

/** Port of the app's dev server. */
export const APP_DEV_PORT = portFromEnv('COMPIO_APP_PORT', 5173)
