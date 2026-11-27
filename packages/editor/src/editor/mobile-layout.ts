import { Facet, type EditorState } from '@codemirror/state'
import { isMobileDevice } from '@compio/web-ui'

/**
 * Whether an editor uses the touch layout: format-on-type, tap-to-open result
 * tooltips with actions, and the bottom toolbar. Lets a host force the touch
 * layout on a desktop browser, or opt out of it on a phone.
 */
export const mobileLayout = Facet.define<boolean, boolean | undefined>({
  combine: values => values[0],
})

/** The layout chosen with `mobileLayout`, or the device's own when unset. */
export function isMobileLayout(state: EditorState): boolean {
  return state.facet(mobileLayout) ?? isMobileDevice()
}
