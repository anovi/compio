// Types example scenes into a phone-shaped Compio editor and keeps the hero's
// chapter buttons in sync with the scene being typed.

import { initializeRatesStore } from '@compio/calculator'
import { createEditor, fakeCursor, type EditorInstance } from '@compio/editor'
import { iconSvg, type IconName } from '@compio/web-ui'

export interface PhoneDemoScene {
  /** Chapter title shown beside the phone. */
  title: string
  /** Text typed into the editor, one character at a time. */
  document: string
}

const START_DELAY_MS = 700
const CHARACTER_DELAY_MS = 55
const CHARACTER_JITTER_MS = 45
const LINE_PAUSE_MS = 500
const SCENE_HOLD_MS = 2800
/** Space kept below the typed line when the editor scrolls to follow it. */
const LINE_MARGIN_PX = 12

/** Icons of the app's top panel, in order; `end` starts the right-hand group. */
const CONTROLS: { icon: IconName; end?: boolean }[] = [
  { icon: 'menu' },
  { icon: 'plus' },
  { icon: 'function', end: true },
  { icon: 'undo' },
  { icon: 'redo' },
  { icon: 'gear' },
]

function renderControls(container: HTMLElement) {
  container.replaceChildren(...CONTROLS.map(({ icon, end }) => {
    const control = document.createElement('span')
    control.className = end ? 'phone-demo__control phone-demo__control--end' : 'phone-demo__control'
    control.innerHTML = iconSvg(icon)
    return control
  }))
}

function parseScenes(figure: HTMLElement): PhoneDemoScene[] {
  try {
    const scenes: unknown = JSON.parse(figure.dataset.scenes ?? '[]')
    return Array.isArray(scenes) ? scenes as PhoneDemoScene[] : []
  } catch {
    return []
  }
}

function initializePhoneDemo(figure: HTMLElement): () => void {
  const host = figure.querySelector<HTMLElement>('[data-phone-demo-editor]')
  const scenes = parseScenes(figure)
  if (!host || scenes.length === 0) return () => undefined

  const controls = figure.querySelector<HTMLElement>('[data-phone-demo-controls]')
  if (controls) renderControls(controls)

  const chapters = Array.from(
    document.querySelectorAll<HTMLButtonElement>(`[data-hero-chapters="${CSS.escape(figure.id)}"] [data-scene]`),
  )

  const colorScheme = window.matchMedia('(prefers-color-scheme: dark)')
  const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)')

  host.replaceChildren()
  const editor: EditorInstance = createEditor({
    parent: host,
    doc: '',
    isDark: colorScheme.matches,
    // Read-only keeps the editor from taking focus, so visitors scroll the page
    // freely over the phone; the demo still types by dispatching changes.
    readOnly: true,
    // Half-typed lines would otherwise flash suggestions and error underlines.
    autocomplete: false,
    lint: false,
    mobile: true,
    mobileToolbar: { pinned: true },
    // Without focus there is no native caret, so the demo draws its own.
    extraExtensions: [fakeCursor()],
  })
  const { view } = editor
  void initializeRatesStore()

  let sceneIndex = 0
  let typed = 0
  let timer = 0
  /** Typing runs only while the phone is on screen. */
  let visible = false

  function currentScene() {
    return scenes[sceneIndex]
  }

  function syncChapters() {
    const length = currentScene().document.length
    const progress = length > 0 ? typed / length : 1
    chapters.forEach((element, index) => {
      if (index === sceneIndex) {
        element.setAttribute('aria-current', 'true')
        element.style.setProperty('--chapter-progress', progress.toFixed(4))
      } else {
        element.removeAttribute('aria-current')
        element.style.removeProperty('--chapter-progress')
      }
    })
  }

  /**
   * Keeps the end of the document in view by scrolling the editor alone.
   * `scrollIntoView` would also scroll the page, fighting the visitor.
   */
  function revealEnd() {
    view.requestMeasure({
      read: () => ({
        end: view.coordsAtPos(view.state.doc.length),
        scroller: view.scrollDOM.getBoundingClientRect(),
      }),
      write: ({ end, scroller }) => {
        if (!end) return
        const overflow = end.bottom - scroller.bottom + LINE_MARGIN_PX
        if (overflow > 0) view.scrollDOM.scrollTop += overflow
      },
    })
  }

  function replaceDocument(text: string) {
    view.dispatch({
      changes: { from: 0, to: view.state.doc.length, insert: text },
      selection: { anchor: text.length },
    })
    view.scrollDOM.scrollTop = 0
    revealEnd()
  }

  function stopTimer() {
    window.clearTimeout(timer)
    timer = 0
  }

  function schedule(delay: number) {
    window.clearTimeout(timer)
    timer = window.setTimeout(step, delay)
  }

  /** Types the next character, or moves on to the next scene once this one has been shown. */
  function step() {
    timer = 0
    const text = currentScene().document

    if (typed >= text.length) {
      showScene((sceneIndex + 1) % scenes.length)
      schedule(START_DELAY_MS)
      return
    }

    const character = text[typed]
    const end = view.state.doc.length
    view.dispatch({
      changes: { from: end, insert: character },
      selection: { anchor: end + character.length },
      userEvent: 'input.type',
    })
    typed += 1
    syncChapters()
    revealEnd()

    if (typed >= text.length) schedule(SCENE_HOLD_MS)
    else if (character === '\n') schedule(LINE_PAUSE_MS)
    else schedule(CHARACTER_DELAY_MS + Math.random() * CHARACTER_JITTER_MS)
  }

  /** Clears the editor for a scene, or shows it complete when motion is reduced. */
  function showScene(index: number) {
    sceneIndex = index
    const text = currentScene().document
    typed = reducedMotion.matches ? text.length : 0
    replaceDocument(reducedMotion.matches ? text : '')
    syncChapters()
  }

  function resume() {
    if (!visible || reducedMotion.matches || timer) return
    schedule(START_DELAY_MS)
  }

  const chapterHandlers = chapters.map((element) => {
    const handler = () => {
      const index = Number(element.dataset.scene)
      if (!Number.isInteger(index) || index < 0 || index >= scenes.length) return
      stopTimer()
      showScene(index)
      resume()
    }
    element.addEventListener('click', handler)
    return () => element.removeEventListener('click', handler)
  })

  const observer = new IntersectionObserver(([entry]) => {
    visible = entry.isIntersecting
    if (visible) resume()
    else stopTimer()
  })
  observer.observe(figure)

  function syncColorScheme(event: MediaQueryListEvent) {
    editor.setColorScheme(event.matches)
  }

  function syncReducedMotion() {
    stopTimer()
    showScene(sceneIndex)
    resume()
  }

  colorScheme.addEventListener('change', syncColorScheme)
  reducedMotion.addEventListener('change', syncReducedMotion)

  showScene(0)

  return () => {
    stopTimer()
    observer.disconnect()
    for (const removeHandler of chapterHandlers) removeHandler()
    colorScheme.removeEventListener('change', syncColorScheme)
    reducedMotion.removeEventListener('change', syncReducedMotion)
    editor.destroy()
  }
}

export function initializePhoneDemos(): () => void {
  const cleanups = Array.from(
    document.querySelectorAll<HTMLElement>('[data-phone-demo]'),
    initializePhoneDemo,
  )

  return () => {
    for (const cleanup of cleanups) cleanup()
  }
}
