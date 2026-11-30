import { registerSW } from 'virtual:pwa-register'
import { initializeRatesStore } from '@compio/calculator'
import '@compio/editor/styles.css'
import '@compio/web-ui/styles.css'

import { mountApp } from './app'
import { mountInstallPromptButton } from './pwa'

const root = document.querySelector<HTMLDivElement>('#editor')
if (!root) {
  throw new Error('#editor missing')
}

// iOS Safari only applies :active (press states in menus and lists) when a
// touch listener exists on the page.
document.addEventListener('touchstart', () => {}, { passive: true })

await mountApp(root)

// Dev-only colour playground, opt-in: open the app with `?hue` in the URL.
if (import.meta.env.DEV && new URLSearchParams(window.location.search).has('hue')) {
  void import('./dev/hue-slider').then(({ mountHueSlider }) => mountHueSlider())
}

registerSW({ immediate: true })
mountInstallPromptButton()

void initializeRatesStore()
