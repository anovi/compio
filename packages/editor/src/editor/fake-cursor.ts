import { EditorView, RectangleMarker, layer } from '@codemirror/view'
import type { Extension } from '@codemirror/state'

/**
 * Draws a blinking cursor at the main selection head while the editor does not
 * have focus, so a host can show typing without focusing the editor (which
 * would open the on-screen keyboard and pull the page around). Once the editor
 * has focus the native caret takes over.
 *
 * The cursor stays solid while it moves. CodeMirror reuses a marker's element
 * when only its position changes, which would keep the blink running, so each
 * move alternates the class: a new class gets a new element and a fresh blink.
 */
export function fakeCursor(): Extension {
  let phase = false
  return [
    layer({
      above: true,
      class: 'cm-fakeCursorLayer',
      markers(view) {
        if (view.hasFocus) return []
        const className = phase ? 'cm-fakeCursor cm-fakeCursor-b' : 'cm-fakeCursor cm-fakeCursor-a'
        return RectangleMarker.forRange(view, className, view.state.selection.main)
          .filter(marker => marker.height != null && marker.height > 0)
      },
      update(update) {
        const moved = update.docChanged || update.selectionSet
        if (moved) phase = !phase
        return moved || update.focusChanged || update.geometryChanged
      },
    }),
    EditorView.baseTheme({
      '.cm-fakeCursorLayer': {
        pointerEvents: 'none',
      },
      '.cm-fakeCursor': {
        borderLeft: '2px solid var(--accent, currentColor)',
        marginLeft: '-1px',
        animation: 'cm-fake-cursor-blink 1.2s steps(1) 0.6s infinite',
      },
      '@keyframes cm-fake-cursor-blink': {
        '50%': { opacity: 0 },
      },
      '@media (prefers-reduced-motion: reduce)': {
        '.cm-fakeCursor': { animation: 'none' },
      },
    }),
  ]
}
