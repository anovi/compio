import type { EditorInstance } from '@compio/editor'
import type { AppPreferencesStore } from '../documents'
import {
  DEFAULT_PALETTE,
  applyPalette,
  applyTheme,
  oppositeColorScheme,
  resolveInitialTheme,
  type ColorScheme,
  type PaletteId,
} from '../theme'

export type ThemeController = {
  scheme: ColorScheme
  palette: PaletteId
  toggle(): void
  setPalette(palette: PaletteId): void
  bind(options: { editor: EditorInstance }): void
}

export async function createThemeController(
  preferencesStore: AppPreferencesStore,
): Promise<ThemeController> {
  const [storedColorScheme, storedPalette] = await Promise.all([
    preferencesStore.getColorScheme(),
    preferencesStore.getPalette(),
  ])
  let colorScheme: ColorScheme = resolveInitialTheme(storedColorScheme)
  let palette = storedPalette ?? DEFAULT_PALETTE
  applyPalette(palette, { persistCache: storedPalette !== null })
  applyTheme(colorScheme, { persistCache: storedColorScheme !== null })

  let editor: EditorInstance | null = null

  return {
    get scheme() {
      return colorScheme
    },

    get palette() {
      return palette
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

    setPalette(nextPalette) {
      palette = nextPalette
      applyPalette(palette)
      void preferencesStore.setPalette(palette)
    },
  }
}
