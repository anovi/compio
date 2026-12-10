/**
 * Fixed URLs of the Compio app, which is deployed on the same origin as the
 * website (see deploy/assemble.mjs). The website only links to these; it
 * never imports or copies files from apps/pwa.
 */

/** Address of the installable Compio app. */
export const APP_URL = '/app/'

/** The app's web app manifest, served from the origin root. */
export const MANIFEST_URL = '/manifest.webmanifest'

/** Production origin, for canonical and Open Graph absolute links. */
export const SITE_URL = 'https://compio.app'

/**
 * Link preview image shared by the website and the app, served from the
 * origin root (apps/website/public). 1200×630.
 */
export const OG_IMAGE_URL = `${SITE_URL}/og-image.png`
