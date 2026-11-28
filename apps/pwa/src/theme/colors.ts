export const THEME_STORAGE_KEY = 'compio-theme'
export const HUE_STORAGE_KEY = 'compio-hue'

export type ColorScheme = 'light' | 'dark'

export type HuePreset = { id: string; label: string; hue: number }

/** Colour switcher choices. Every theme colour is derived from one hue. */
export const HUE_PRESETS: readonly HuePreset[] = [
  { id: 'olive', label: 'Olive', hue: 115 },
  { id: 'teal', label: 'Teal', hue: 190 },
  { id: 'blue', label: 'Blue', hue: 255 },
  { id: 'violet', label: 'Violet', hue: 295 },
  { id: 'rose', label: 'Rose', hue: 355 },
  { id: 'amber', label: 'Amber', hue: 70 },
]

export const DEFAULT_HUE = 115

/** Background lightness and chroma per scheme; keep in sync with `pwa-styles.css`. */
const BACKGROUND_LC: Record<ColorScheme, [l: number, c: number]> = {
  dark: [0.205, 0.012],
  light: [0.985, 0.007],
}

export function normalizeHue(hue: number): number {
  return ((Math.round(hue) % 360) + 360) % 360
}

export function parseHue(value: string | null | undefined): number | null {
  if (value == null || value.trim() === '') return null
  const hue = Number(value)
  return Number.isFinite(hue) ? normalizeHue(hue) : null
}

/** Colour of a hue preset's swatch. */
export function hueSwatchColor(hue: number): string {
  return `oklch(0.72 0.12 ${normalizeHue(hue)})`
}

/** OKLCH to an sRGB hex string (gamut-clipped), for places that need a plain colour. */
export function oklchToHex(l: number, c: number, h: number): string {
  const rad = (h * Math.PI) / 180
  const a = c * Math.cos(rad)
  const b = c * Math.sin(rad)
  const l_ = (l + 0.3963377774 * a + 0.2158037573 * b) ** 3
  const m_ = (l - 0.1055613458 * a - 0.0638541728 * b) ** 3
  const s_ = (l - 0.0894841775 * a - 1.291485548 * b) ** 3
  const linear = [
    4.0767416621 * l_ - 3.3077115913 * m_ + 0.2309699292 * s_,
    -1.2684380046 * l_ + 2.6097574011 * m_ - 0.3413193965 * s_,
    -0.0041960863 * l_ - 0.7034186147 * m_ + 1.707614701 * s_,
  ]
  return (
    '#' +
    linear
      .map((v) => {
        const srgb = v <= 0.0031308 ? 12.92 * v : 1.055 * v ** (1 / 2.4) - 0.055
        const byte = Math.round(Math.min(Math.max(srgb, 0), 1) * 255)
        return byte.toString(16).padStart(2, '0')
      })
      .join('')
  )
}

export function themeBgColor(scheme: ColorScheme, hue: number = DEFAULT_HUE): string {
  const [l, c] = BACKGROUND_LC[scheme]
  return oklchToHex(l, c, normalizeHue(hue))
}

export const DARK_MODE_BG = themeBgColor('dark')
export const LIGHT_MODE_BG = themeBgColor('light')
