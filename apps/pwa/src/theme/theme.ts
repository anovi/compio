import { setIconButtonIcon } from '@compio/web-ui'
import type { IconName } from '@compio/web-ui'

import {
  DEFAULT_HUE,
  HUE_STORAGE_KEY,
  THEME_STORAGE_KEY,
  normalizeHue,
  themeBgColor,
  type ColorScheme,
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

function syncThemeColorMeta(): void {
  const root = document.documentElement
  const scheme: ColorScheme = root.dataset.theme === 'light' ? 'light' : 'dark'
  const hue = Number(root.style.getPropertyValue('--compio-hue') || DEFAULT_HUE)
  const meta = document.querySelector<HTMLMetaElement>('meta[name="theme-color"]')
  if (meta) meta.content = themeBgColor(scheme, hue)
}

export function applyTheme(theme: ColorScheme, options: { persistCache?: boolean } = {}): void {
  const { persistCache = true } = options
  document.documentElement.dataset.theme = theme
  syncThemeColorMeta()
  if (persistCache) cacheValue(THEME_STORAGE_KEY, theme)
}

/** Sets the hue every theme colour is derived from (`--compio-hue`). */
export function applyHue(hue: number, options: { persistCache?: boolean } = {}): void {
  const { persistCache = true } = options
  const value = String(normalizeHue(hue))
  document.documentElement.style.setProperty('--compio-hue', value)
  syncThemeColorMeta()
  if (persistCache) cacheValue(HUE_STORAGE_KEY, value)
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
