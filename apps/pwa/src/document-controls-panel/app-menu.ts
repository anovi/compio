import type { AppContext } from '../app'
import { mountPopupMenu } from '@compio/web-ui'
import {
  isStandaloneApp,
  isInstallPromptAvailable,
  onInstallAvailabilityChange,
  triggerInstallPrompt,
} from '../pwa'
import { PALETTES, themeToggleIcon, themeToggleLabel } from '../theme'

/** Row of palette swatches; picking one recolours the app and editor in place. */
function createHueSwitcher(ctx: AppContext): HTMLElement {
  const row = document.createElement('div')
  row.className = 'app-menu-hues'
  row.setAttribute('role', 'group')
  row.setAttribute('aria-label', 'Colour')

  const buttons = PALETTES.map((palette) => {
    const button = document.createElement('button')
    button.type = 'button'
    button.className = 'app-menu-hues__swatch'
    button.title = palette.label
    button.dataset.palette = palette.id
    button.setAttribute('role', 'menuitemradio')
    button.setAttribute('aria-label', palette.label)
    button.addEventListener('click', () => {
      ctx.theme.setPalette(palette.id)
      sync()
    })
    return { button, id: palette.id }
  })

  const sync = () => {
    for (const { button, id } of buttons) {
      button.setAttribute('aria-checked', String(id === ctx.theme.palette))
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
        // The website's manual, on the same origin as the app.
        href: '/docs/',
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
