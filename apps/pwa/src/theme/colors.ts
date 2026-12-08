export const THEME_STORAGE_KEY = 'compio-theme'
export const PALETTE_STORAGE_KEY = 'compio-palette'


export type ColorScheme = 'light' | 'dark'

/**
 * Colour switcher choices. JavaScript only knows their ids: hues and the
 * per-scheme chroma / lightness tuning live in `pwa-styles.css` under
 * `[data-palette="…"]`.
 */
export const PALETTES = [
  { id: 'olive', label: 'Olive' },
  { id: 'teal', label: 'Teal' },
  { id: 'blue', label: 'Blue' },
  { id: 'violet', label: 'Violet' },
  { id: 'rose', label: 'Rose' },
  { id: 'amber', label: 'Amber' },
] as const

export type PaletteId = (typeof PALETTES)[number]['id']

export const DEFAULT_PALETTE: PaletteId = 'olive'

export function isPaletteId(value: unknown): value is PaletteId {
  return PALETTES.some((palette) => palette.id === value)
}

export function parsePalette(value: string | null | undefined): PaletteId | null {
  if (value == null) return null
  return isPaletteId(value) ? value : null
}

/**
 * Page background (`--background` in `pwa-styles.css`) for each palette and
 * scheme, as sRGB hex for `<meta name="theme-color">`. The inline script in
 * `index.html` uses it to set the colour before first paint, because Chrome's
 * installed-app title bar doesn't always repaint when it changes later.
 * `colors.spec.ts` checks it against the CSS.
 */
export const THEME_COLORS: Record<PaletteId, Record<ColorScheme, string>> = {
  olive: { dark: '#171715', light: '#fafaf9' },
  teal: { dark: '#151817', light: '#f9fafa' },
  blue: { dark: '#161719', light: '#f9fafb' },
  violet: { dark: '#171719', light: '#fafafb' },
  rose: { dark: '#191617', light: '#fbfafa' },
  amber: { dark: '#181715', light: '#fbfaf9' },
}

/**
 * Static manifest colour (light background, default palette); browsers read it
 * before any CSS, and Chrome uses it for the title bar of app windows showing
 * website pages (the website is light only).
 */
export const MANIFEST_BG = THEME_COLORS[DEFAULT_PALETTE].light
