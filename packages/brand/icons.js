// Icon file names shared by the app and the website. `npm run icons`
// (scripts/icons.mjs) renders icons/*.svg into both apps' public folders and
// bumps this version, so browsers and installed apps fetch the new files.
export const ICON_ASSETS_VERSION = 11

/** `favicon.svg` → `favicon.v<ICON_ASSETS_VERSION>.svg` */
export function versionedIconAsset(name) {
  const dot = name.lastIndexOf('.')
  if (dot === -1) return `${name}.v${ICON_ASSETS_VERSION}`
  return `${name.slice(0, dot)}.v${ICON_ASSETS_VERSION}${name.slice(dot)}`
}
