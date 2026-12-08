/**
 * Fixed URLs of the Compio app, which is deployed on the same origin as the
 * website (see deploy/assemble.mjs). The website only links to these; it
 * never imports or copies files from apps/pwa.
 */

/** Address of the installable Compio app. */
export const APP_URL = '/app/'

/** The app's web app manifest, served from the origin root. */
export const MANIFEST_URL = '/manifest.webmanifest'
