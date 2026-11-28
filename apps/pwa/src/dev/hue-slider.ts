import './hue-slider.css'

/**
 * Dev-only playground: a slider pinned to the top of the page that rotates the
 * OKLCH hue of every literal colour in the loaded stylesheets: `oklch()` as
 * written, and hex / `rgb()` converted to `oklch()` first. Colours derived
 * from variables (`oklch(from …)`, `color-mix()`) follow their sources.
 * Nothing is saved; reload to get the original colours back.
 */

/**
 * Literal colours: `oklch(L C H …)` (never the relative `oklch(from …)` form),
 * `rgb()`/`rgba()` with plain numbers, and hex not inside `url(#…)`.
 */
const COLOR =
  /oklch\(\s*([\d.]+%?)\s+([\d.]+%?)\s+([\d.]+)(?:deg)?(?=[\s/)])|rgba?\(\s*([\d.]+)[\s,]+([\d.]+)[\s,]+([\d.]+)\s*(?:[,/]\s*([\d.]+%?)\s*)?\)|(?<!\()#([0-9a-f]{8}|[0-9a-f]{6}|[0-9a-f]{3,4})\b/gi

/** Original declaration values, so rotations never compound. */
const originals = new WeakMap<CSSStyleDeclaration, Map<string, string>>()

/** sRGB channels (0..1) to OKLCH lightness, chroma and hue. */
function srgbToOklch(r: number, g: number, b: number): [l: number, c: number, h: number] {
  const lin = (v: number) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)
  const [R, G, B] = [lin(r), lin(g), lin(b)]
  const l = Math.cbrt(0.4122214708 * R + 0.5363325363 * G + 0.0514459929 * B)
  const m = Math.cbrt(0.2119034982 * R + 0.6806995451 * G + 0.1073969566 * B)
  const s = Math.cbrt(0.0883024619 * R + 0.2817188376 * G + 0.6299787005 * B)
  const L = 0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s
  const a = 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s
  const bb = 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s
  return [L, Math.hypot(a, bb), (Math.atan2(bb, a) * 180) / Math.PI]
}

const round = (n: number) => Number(n.toFixed(4))
const rotate = (hue: number, degrees: number) => round((((hue + degrees) % 360) + 360) % 360)

function rgbAsOklch(r: number, g: number, b: number, alpha: string | undefined, degrees: number): string {
  const [l, c, h] = srgbToOklch(r, g, b)
  return `oklch(${round(l)} ${round(c)} ${rotate(h, degrees)}${alpha != null ? ` / ${alpha}` : ''})`
}

function parseHex(hex: string): [number, number, number, string | undefined] {
  const full = hex.length <= 4 ? [...hex].map((d) => d + d).join('') : hex
  const n = (i: number) => Number.parseInt(full.slice(i, i + 2), 16) / 255
  return [n(0), n(2), n(4), full.length === 8 ? String(round(n(6))) : undefined]
}

function rotateValue(value: string, degrees: number): string {
  return value.replace(COLOR, (match, l?: string, c?: string, h?: string, r?: string, g?: string, b?: string, alpha?: string, hex?: string) => {
    if (l != null && c != null && h != null) return `oklch(${l} ${c} ${rotate(Number.parseFloat(h), degrees)}`
    if (r != null && g != null && b != null) {
      return rgbAsOklch(Number(r) / 255, Number(g) / 255, Number(b) / 255, alpha, degrees)
    }
    if (hex != null) {
      const [hr, hg, hb, ha] = parseHex(hex)
      return rgbAsOklch(hr, hg, hb, ha, degrees)
    }
    return match
  })
}

function rotateStyle(style: CSSStyleDeclaration, degrees: number): void {
  let saved = originals.get(style)
  if (saved == null) {
    saved = new Map()
    for (let i = 0; i < style.length; i++) {
      const name = style.item(i)
      const value = style.getPropertyValue(name)
      if (rotateValue(value, 180) !== value) saved.set(name, value)
    }
    originals.set(style, saved)
  }
  for (const [name, value] of saved) {
    // At 0° restore the source exactly, not its oklch() conversion.
    style.setProperty(name, degrees === 0 ? value : rotateValue(value, degrees), style.getPropertyPriority(name))
  }
}

function rotateRules(rules: CSSRuleList, degrees: number): void {
  for (const rule of Array.from(rules)) {
    if ('style' in rule && rule.style instanceof CSSStyleDeclaration) rotateStyle(rule.style, degrees)
    // Layers, media queries and nested rules.
    if ('cssRules' in rule && rule.cssRules instanceof CSSRuleList) rotateRules(rule.cssRules, degrees)
  }
}

function applyHue(degrees: number): void {
  for (const sheet of Array.from(document.styleSheets)) {
    try {
      rotateRules(sheet.cssRules, degrees)
    } catch {
      // Cross-origin sheets can't be read.
    }
  }
}

/**
 * Lets the bar be dragged by anything except its controls. Once moved, it is
 * placed by `left`/`top` and kept inside the viewport.
 */
function makeDraggable(bar: HTMLElement): void {
  let drag: { id: number; dx: number; dy: number; moved: boolean } | null = null

  bar.addEventListener('pointerdown', (e) => {
    if (e.button !== 0 || (e.target as Element).closest('input, button')) return
    e.preventDefault()
    const rect = bar.getBoundingClientRect()
    drag = { id: e.pointerId, dx: e.clientX - rect.left, dy: e.clientY - rect.top, moved: false }
    bar.setPointerCapture(e.pointerId)
    bar.classList.add('dev-hue-slider--dragging')
  })

  bar.addEventListener('pointermove', (e) => {
    if (drag?.id !== e.pointerId) return
    drag.moved = true
    const maxX = window.innerWidth - bar.offsetWidth
    const maxY = window.innerHeight - bar.offsetHeight
    bar.style.left = `${Math.min(Math.max(e.clientX - drag.dx, 0), Math.max(maxX, 0))}px`
    bar.style.top = `${Math.min(Math.max(e.clientY - drag.dy, 0), Math.max(maxY, 0))}px`
    bar.style.translate = 'none'
  })

  const end = (e: PointerEvent) => {
    if (drag?.id !== e.pointerId) return
    const moved = drag.moved
    drag = null
    bar.classList.remove('dev-hue-slider--dragging')
    // The bar is a <label>: don't let the release count as a click on it.
    if (moved) bar.addEventListener('click', (c) => c.preventDefault(), { capture: true, once: true })
  }
  bar.addEventListener('pointerup', end)
  bar.addEventListener('pointercancel', end)
}

export function mountHueSlider(): void {
  const bar = document.createElement('label')
  bar.className = 'dev-hue-slider'

  const grip = document.createElement('span')
  grip.className = 'dev-hue-slider__grip'
  grip.textContent = '⠿'
  grip.setAttribute('aria-hidden', 'true')

  const name = document.createElement('span')
  name.textContent = 'Hue'

  const input = document.createElement('input')
  input.type = 'range'
  input.min = '-180'
  input.max = '180'
  input.step = '1'
  input.value = '0'

  const readout = document.createElement('output')

  const reset = document.createElement('button')
  reset.type = 'button'
  reset.textContent = 'Reset'

  const update = () => {
    const degrees = Number(input.value)
    readout.value = `${degrees > 0 ? '+' : ''}${degrees}°`
    applyHue(degrees)
  }

  input.addEventListener('input', update)
  reset.addEventListener('click', () => {
    input.value = '0'
    update()
  })

  // Vite swaps <style> tags on CSS hot reload; rotate the new rules too.
  new MutationObserver(update).observe(document.head, { childList: true, subtree: true, characterData: true })

  bar.append(grip, name, input, readout, reset)
  document.body.append(bar)
  makeDraggable(bar)
  update()
}
