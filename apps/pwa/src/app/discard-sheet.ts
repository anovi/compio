import type { EditorView } from '@codemirror/view'

export type DiscardedSheet = {
  /** Throws the captured sheet off-screen, revealing the editor underneath. */
  discard(): void
  /** Removes the captured sheet immediately, without animating. */
  remove(): void
}

const DISCARD_DURATION_MS = 420

function prefersReducedMotion(): boolean {
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches
}

/**
 * Visual-only effect: snapshots the editor's visible content into a fixed
 * overlay so the editor itself can switch documents underneath, then slides
 * the snapshot away to the left like a discarded sheet of paper.
 *
 * The overlay is clipped to the viewport (no horizontal scroll), ignores
 * pointer events and is removed once the animation ends.
 */
export function captureDiscardedSheet(view: EditorView): DiscardedSheet | null {
  if (prefersReducedMotion() || typeof Element.prototype.animate !== 'function') return null

  const scroller = view.scrollDOM
  const rect = scroller.getBoundingClientRect()
  if (rect.width === 0 || rect.height === 0) return null

  const layer = document.createElement('div')
  layer.className = 'discard-sheet-layer'
  layer.style.top = `${rect.top}px`
  layer.setAttribute('aria-hidden', 'true')
  layer.inert = true

  // Mirror the editor host (`.pwa-editor.compio-editor[data-compio-theme]`),
  // which defines the syntax-highlighting tokens and editor styles.
  const host = view.dom.parentElement
  const sheet = document.createElement('div')
  sheet.className = host?.className ?? ''
  sheet.classList.add('discard-sheet')
  if (host?.dataset.compioTheme) sheet.dataset.compioTheme = host.dataset.compioTheme

  // Reuse the editor's theme classes so the copy renders identically.
  const editorCopy = document.createElement('div')
  editorCopy.className = view.dom.className
  editorCopy.classList.remove('cm-focused')

  const scrollerCopy = scroller.cloneNode(true) as HTMLElement
  editorCopy.append(scrollerCopy)
  sheet.append(editorCopy)
  layer.append(sheet)
  document.body.append(layer)

  scrollerCopy.scrollTop = scroller.scrollTop
  scrollerCopy.scrollLeft = scroller.scrollLeft

  return {
    discard() {
      const animation = sheet.animate(
        [
          { transform: 'none', boxShadow: 'none' },
          { transform: 'translateX(1%) scale(0.98)', boxShadow: 'var(--shadow-lg)', offset: 0.15 },
          { transform: 'translateX(-115%) translateY(6%) rotate(-10deg) scale(0.96)', boxShadow: 'var(--shadow-lg)' },
        ],
        { duration: DISCARD_DURATION_MS, easing: 'cubic-bezier(0.5, 0, 0.75, 0.4)', fill: 'forwards' },
      )
      animation.finished.then(() => layer.remove(), () => layer.remove())
    },
    remove() {
      layer.remove()
    },
  }
}
