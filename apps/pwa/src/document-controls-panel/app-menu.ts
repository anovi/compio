import type { AppContext } from '../app'
import { mountPopupMenu } from '@compio/web-ui'
import {
  isStandaloneApp,
  isInstallPromptAvailable,
  onInstallAvailabilityChange,
  triggerInstallPrompt,
} from '../pwa'
import { HUE_PRESETS, hueSwatchColor, themeToggleIcon, themeToggleLabel } from '../theme'

/** Row of hue swatches; picking one recolours the app and editor in place. */
function createHueSwitcher(ctx: AppContext): HTMLElement {
  const row = document.createElement('div')
  row.className = 'app-menu-hues'
  row.setAttribute('role', 'group')
  row.setAttribute('aria-label', 'Colour')

  const buttons = HUE_PRESETS.map((preset) => {
    const button = document.createElement('button')
    button.type = 'button'
    button.className = 'app-menu-hues__swatch'
    button.title = preset.label
    button.setAttribute('role', 'menuitemradio')
    button.setAttribute('aria-label', preset.label)
    button.style.setProperty('--swatch', hueSwatchColor(preset.hue))
    button.addEventListener('click', () => {
      ctx.theme.setHue(preset.hue)
      sync()
    })
    return { button, hue: preset.hue }
  })

  const sync = () => {
    for (const { button, hue } of buttons) {
      button.setAttribute('aria-checked', String(hue === ctx.theme.hue))
    }
  }

  sync()
  row.append(...buttons.map(({ button }) => button))
  return row
}

function isInstallMenuItemVisible(): boolean {
  return !isStandaloneApp() && isInstallPromptAvailable()
}

/** Popup menu for app links and install; toggles from `trigger`. */
export function mountAppMenu(trigger: HTMLButtonElement, ctx: AppContext): () => void {
  const popup = mountPopupMenu(trigger, {
    items: () => [
      {
        kind: 'action',
        id: 'theme',
        label: themeToggleLabel(ctx.theme.scheme),
        icon: themeToggleIcon(ctx.theme.scheme),
        onClick: () => ctx.theme.toggle(),
      },
      { kind: 'custom', id: 'hue', render: () => createHueSwitcher(ctx) },
      {
        kind: 'action',
        id: 'install',
        label: 'Install the app',
        hidden: !isInstallMenuItemVisible(),
        onClick: triggerInstallPrompt,
      },
      {
        kind: 'link',
        label: 'User Manual',
        href: 'https://github.com/anovi/compio/wiki/Compio-User-Manual',
      },
      {
        kind: 'link',
        label: 'Found a bug or have request?',
        href: 'https://github.com/anovi/compio/issues',
      },
      { kind: 'separator' },
      {
        kind: 'link',
        label: 'Author: Aleksei Novichkov',
        href: 'http://novichkov.link',
      },
      // {
      //   kind: 'link',
      //   label: 'GitHub',
      //   href: 'https://github.com/anovi/compio',
      // },
    ],
  })

  const stopAvailabilityListener = onInstallAvailabilityChange(() => {
    if (popup.isOpen()) popup.render()
  })

  return () => {
    stopAvailabilityListener()
    popup.destroy()
  }
}
