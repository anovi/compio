import Decimal from 'decimal.js'

import { formatNumberFixed } from './result-format'

/** Every count runs this long, whatever the size of the change. */
export const RESULT_COUNTER_DURATION_MS = 450

type CounterState = {
  /** Value currently shown, including mid-animation frames. */
  shown: Decimal
  frame: number | null
}

const counters = new WeakMap<HTMLElement, CounterState>()

/** Ease-out cubic: fast start, gentle landing on the final value. */
export function easeOutCubic(t: number): number {
  const k = 1 - Math.min(Math.max(t, 0), 1)
  return 1 - k * k * k
}

/**
 * Digits after the decimal point in a displayed number, ignoring any exponent:
 * 2 for `1 234.50`, 1 for `1.5e+30`.
 */
export function fractionDigitsOf(text: string): number {
  const significand = text.split('e')[0]!
  const dot = significand.indexOf('.')
  return dot === -1 ? 0 : significand.length - dot - 1
}

/**
 * Text of one counter frame: `from` moved toward `to` by `progress` (0..1),
 * written with the final text's decimals, in scientific notation wherever the
 * frame's value is as large as results that display that way.
 */
export function counterFrameText(
  from: Decimal,
  to: Decimal,
  progress: number,
  fractionDigits: number,
): string {
  const value = from.plus(to.minus(from).times(easeOutCubic(progress)))
  const text = formatNumberFixed(value, fractionDigits)
  // Rounding a small negative number can print as `-0.00`.
  return /^-[0.\s]*$/.test(text) ? text.slice(1) : text
}

function prefersReducedMotion(el: HTMLElement): boolean {
  return el.ownerDocument.defaultView?.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false
}

function stop(state: CounterState | undefined, el: HTMLElement): void {
  if (state?.frame == null) return
  el.ownerDocument.defaultView?.cancelAnimationFrame(state.frame)
  state.frame = null
}

/** Shows `value` as `text` right away, cancelling any count in progress. */
export function setCounter(el: HTMLElement, value: Decimal | null, text: string): void {
  stop(counters.get(el), el)
  el.style.removeProperty('width')
  el.textContent = text
  if (value != null && value.isFinite()) counters.set(el, { shown: value, frame: null })
  else counters.delete(el)
}

/**
 * Counts the number in `el` from the value it shows now to `value`, landing
 * on `text`. The element takes the final text's width at once; only the
 * digits move. Falls back to an instant change when there is nothing to
 * count from or the user prefers reduced motion.
 */
export function countTo(el: HTMLElement, value: Decimal | null, text: string): void {
  const state = counters.get(el)
  const win = el.ownerDocument.defaultView
  const from = state?.shown
  if (
    from == null ||
    value == null ||
    !value.isFinite() ||
    from.eq(value) ||
    win?.requestAnimationFrame == null ||
    prefersReducedMotion(el)
  ) {
    setCounter(el, value, text)
    return
  }

  stop(state, el)
  const next: CounterState = { shown: from, frame: null }
  counters.set(el, next)

  const digits = fractionDigitsOf(text)
  // Fixed to the final width so the pill and unit don't move while counting.
  el.style.width = `${text.length}ch`
  el.textContent = counterFrameText(from, value, 0, digits)

  let start: number | null = null
  let scheduling = false
  const tick = (now: number) => {
    start ??= now
    const progress = (now - start) / RESULT_COUNTER_DURATION_MS
    // A frame callback run synchronously (some test stubs) would recurse forever.
    if (progress >= 1 || scheduling) {
      next.frame = null
      setCounter(el, value, text)
      return
    }
    next.shown = from.plus(value.minus(from).times(easeOutCubic(progress)))
    el.textContent = counterFrameText(from, value, progress, digits)
    schedule()
  }
  const schedule = () => {
    scheduling = true
    const frame = win.requestAnimationFrame(tick)
    scheduling = false
    // Keep the handle only while the count is still running.
    if (counters.get(el) === next) next.frame = frame
  }
  schedule()
}

/** Cancels a running count, e.g. when the widget's DOM is destroyed. */
export function stopCounter(el: HTMLElement): void {
  stop(counters.get(el), el)
}
