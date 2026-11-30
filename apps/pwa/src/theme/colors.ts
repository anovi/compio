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

/** Hues saved before palettes had ids, for migrating old preferences. */
const LEGACY_HUES: Record<string, PaletteId> = {
  '110': 'olive',
  '115': 'olive',
  '190': 'teal',
  '255': 'blue',
  '295': 'violet',
  '355': 'rose',
  '70': 'amber',
}

export function isPaletteId(value: unknown): value is PaletteId {
  return PALETTES.some((palette) => palette.id === value)
}

export function parsePalette(value: string | null | undefined): PaletteId | null {
  if (value == null) return null
  return isPaletteId(value) ? value : null
}

/** Maps a hue saved by older versions to its palette. */
export function paletteFromLegacyHue(value: string | null | undefined): PaletteId | null {
  if (value == null || value.trim() === '') return null
  return LEGACY_HUES[String(Number(value))] ?? null
}

/** Static manifest colour (dark background, default palette); browsers read it before any CSS. */
export const MANIFEST_BG = '#171813'
