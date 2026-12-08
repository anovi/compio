import { setIconButtonIcon } from '@compio/web-ui'
import type { IconName } from '@compio/web-ui'

import {
  DEFAULT_PALETTE,
  PALETTE_STORAGE_KEY,
  THEME_COLORS,
  THEME_STORAGE_KEY,
  parsePalette,
  type ColorScheme,
  type PaletteId,
} from './colors'

export function systemColorScheme(): ColorScheme {
  if (typeof window === 'undefined') return 'dark'
  return window.matchMedia('(prefers-color-scheme: light)').matches ? 'light' : 'dark'
}

export function resolveInitialTheme(stored: ColorScheme | null): ColorScheme {
  return stored ?? systemColorScheme()
}

export function oppositeColorScheme(theme: ColorScheme): ColorScheme {
  return theme === 'light' ? 'dark' : 'light'
}

function cacheValue(key: string, value: string): void {
  try {
    localStorage.setItem(key, value)
  } catch {
    // Ignore quota / private mode errors.
  }
}

/** Sets `<meta name="theme-color">` to the page background of the current scheme and palette. */
function syncThemeColorMeta(): void {
  const meta = document.querySelector<HTMLMetaElement>('meta[name="theme-color"]')
  if (!meta) return
  const { theme, palette } = document.documentElement.dataset
  if (theme !== 'light' && theme !== 'dark') return
  meta.content = THEME_COLORS[parsePalette(palette) ?? DEFAULT_PALETTE][theme]
}

export function applyTheme(theme: ColorScheme, options: { persistCache?: boolean } = {}): void {
  const { persistCache = true } = options
  document.documentElement.dataset.theme = theme
  syncThemeColorMeta()
  if (persistCache) cacheValue(THEME_STORAGE_KEY, theme)
}

/** Selects the colour palette; its colours are defined in CSS under `[data-palette]`. */
export function applyPalette(palette: PaletteId, options: { persistCache?: boolean } = {}): void {
  const { persistCache = true } = options
  document.documentElement.dataset.palette = palette
  syncThemeColorMeta()
  if (persistCache) cacheValue(PALETTE_STORAGE_KEY, palette)
}

export function themeToggleIcon(theme: ColorScheme): IconName {
  return theme === 'dark' ? 'sun' : 'moon'
}

export function themeToggleLabel(theme: ColorScheme): string {
  return theme === 'dark' ? 'Light mode' : 'Dark mode'
}

export function syncThemeToggleButton(button: HTMLButtonElement, theme: ColorScheme): void {
  setIconButtonIcon(button, themeToggleIcon(theme))
  button.setAttribute('aria-label', themeToggleLabel(theme))
}
