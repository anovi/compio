import { setIconButtonIcon } from '@compio/web-ui'
import type { IconName } from '@compio/web-ui'

import { PALETTE_STORAGE_KEY, THEME_STORAGE_KEY, type ColorScheme, type PaletteId } from './colors'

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

let colorProbe: CanvasRenderingContext2D | null | undefined

/** Any CSS colour as sRGB hex, so the meta tag works in browsers without OKLCH support there. */
function toHex(color: string): string {
  colorProbe ??= document.createElement('canvas').getContext('2d', { willReadFrequently: true })
  if (!colorProbe) return color
  colorProbe.clearRect(0, 0, 1, 1)
  colorProbe.fillStyle = color
  colorProbe.fillRect(0, 0, 1, 1)
  const [r = 0, g = 0, b = 0] = colorProbe.getImageData(0, 0, 1, 1).data
  return '#' + [r, g, b].map((v) => v.toString(16).padStart(2, '0')).join('')
}

/** Copies the page background, as resolved from CSS, into `<meta name="theme-color">`. */
function syncThemeColorMeta(): void {
  const meta = document.querySelector<HTMLMetaElement>('meta[name="theme-color"]')
  if (!meta) return
  const background = getComputedStyle(document.documentElement).backgroundColor
  if (background) meta.content = toHex(background)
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
