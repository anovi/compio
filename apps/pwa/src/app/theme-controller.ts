import type { EditorInstance } from '@compio/editor'
import type { AppPreferencesStore } from '../documents'
import {
  DEFAULT_HUE,
  applyHue,
  applyTheme,
  normalizeHue,
  oppositeColorScheme,
  resolveInitialTheme,
  type ColorScheme,
} from '../theme'

export type ThemeController = {
  scheme: ColorScheme
  hue: number
  toggle(): void
  setHue(hue: number): void
  bind(options: { editor: EditorInstance }): void
}

export async function createThemeController(
  preferencesStore: AppPreferencesStore,
): Promise<ThemeController> {
  const [storedColorScheme, storedHue] = await Promise.all([
    preferencesStore.getColorScheme(),
    preferencesStore.getHue(),
  ])
  let colorScheme: ColorScheme = resolveInitialTheme(storedColorScheme)
  let hue = storedHue ?? DEFAULT_HUE
  applyHue(hue, { persistCache: storedHue !== null })
  applyTheme(colorScheme, { persistCache: storedColorScheme !== null })

  let editor: EditorInstance | null = null

  return {
    get scheme() {
      return colorScheme
    },

    get hue() {
      return hue
    },

    bind(options) {
      editor = options.editor
    },

    toggle() {
      colorScheme = oppositeColorScheme(colorScheme)
      applyTheme(colorScheme)
      void preferencesStore.setColorScheme(colorScheme)
      editor?.setColorScheme(colorScheme === 'dark')
    },

    setHue(nextHue) {
      hue = normalizeHue(nextHue)
      applyHue(hue)
      void preferencesStore.setHue(hue)
    },
  }
}
