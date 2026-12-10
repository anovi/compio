import { simulateManualInstall } from '../pwa'

/**
 * Dev only: shows the install bar, which browsers never offer in development
 * because the dev server registers no service worker. Mimics the browser the
 * app runs in:
 *
 * - Chrome and Edge get a stand-in `beforeinstallprompt` event, which
 *   install-prompt.ts picks up like the real one. Its `prompt()` asks with
 *   `confirm()` in place of the browser's install dialog.
 * - Safari and others without that event get the manual
 *   “Add to Home Screen” instructions, as on iOS.
 */

/** localStorage key install-prompt.ts uses to remember a dismissal or install. */
const INSTALL_STATUS_KEY = 'installation'

/** Forgets a previous dismissal so the bar can mount. Call before mounting it. */
export function resetInstallStatus(): void {
  localStorage.removeItem(INSTALL_STATUS_KEY)
}

export function fireFakeInstallPrompt(): void {
  if (!('onbeforeinstallprompt' in window)) {
    simulateManualInstall()
    return
  }

  let resolveChoice: (choice: { outcome: 'accepted' | 'dismissed'; platform: string }) => void
  const userChoice = new Promise<{ outcome: 'accepted' | 'dismissed'; platform: string }>((resolve) => {
    resolveChoice = resolve
  })
  const event = Object.assign(new Event('beforeinstallprompt', { cancelable: true }), {
    prompt: async () => {
      const accepted = window.confirm('[dev] Stand-in for the browser’s install dialog.\n\nInstall Compio?')
      resolveChoice({ outcome: accepted ? 'accepted' : 'dismissed', platform: 'web' })
    },
    userChoice,
  })
  window.dispatchEvent(event)
}
