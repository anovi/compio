// @vitest-environment jsdom
import Decimal from 'decimal.js'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import {
  counterFrameText,
  countTo,
  easeOutCubic,
  fractionDigitsOf,
  RESULT_COUNTER_DURATION_MS,
  setCounter,
} from './result-counter'

describe('counter frames', () => {
  it('eases from start to end', () => {
    expect(easeOutCubic(0)).toBe(0)
    expect(easeOutCubic(1)).toBe(1)
    expect(easeOutCubic(0.5)).toBeGreaterThan(0.5)
  })

  it('reads the decimals of the final text', () => {
    expect(fractionDigitsOf('49.02')).toBe(2)
    expect(fractionDigitsOf('1 200')).toBe(0)
    expect(fractionDigitsOf('1.5e+30000')).toBe(1)
    expect(fractionDigitsOf('2e+25')).toBe(0)
  })

  it('formats every frame with the final decimals and separators', () => {
    expect(counterFrameText(new Decimal(0), new Decimal(2000), 0.5, 2)).toBe('1 750.00')
    expect(counterFrameText(new Decimal(-0.001), new Decimal(1), 0, 2)).toBe('0.00')
  })

  it('writes huge frames in scientific notation instead of every digit', () => {
    const to = new Decimal('1.5e30000')
    expect(counterFrameText(new Decimal(1), to, 1, 1)).toBe('1.5e+30000')
    expect(counterFrameText(new Decimal(1), to, 0.5, 1)).toMatch(/^\d\.\de\+30000$/)
    // Below the scientific threshold frames stay plain.
    expect(counterFrameText(new Decimal(0), new Decimal('1e21'), 0, 0)).toBe('0')
    expect(counterFrameText(new Decimal(0), new Decimal('1e21'), 1, 0)).toBe('1e+21')
  })
})

describe('countTo', () => {
  let frames: FrameRequestCallback[]

  beforeEach(() => {
    frames = []
    vi.stubGlobal('requestAnimationFrame', (cb: FrameRequestCallback) => frames.push(cb))
    vi.stubGlobal('cancelAnimationFrame', () => {})
  })

  afterEach(() => vi.unstubAllGlobals())

  const flush = (now: number) => frames.splice(0).forEach((cb) => cb(now))

  it('locks the final width at once and lands on the final text after a fixed time', () => {
    const el = document.createElement('span')
    setCounter(el, new Decimal(10), '10.00')

    countTo(el, new Decimal(12345.5), '12 345.50')
    expect(el.style.width).toBe('9ch')
    expect(el.textContent).toBe('10.00')

    flush(0)
    flush(RESULT_COUNTER_DURATION_MS / 2)
    expect(el.textContent).not.toBe('12 345.50')

    flush(RESULT_COUNTER_DURATION_MS)
    expect(el.textContent).toBe('12 345.50')
    expect(el.style.width).toBe('')
    expect(frames).toHaveLength(0)
  })

  it('changes instantly when there is no previous number', () => {
    const el = document.createElement('span')
    countTo(el, new Decimal(5), '5')
    expect(el.textContent).toBe('5')
    expect(frames).toHaveLength(0)
  })
})
