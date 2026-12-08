import assert from 'node:assert'
import { readFileSync } from 'node:fs'

import { PALETTES, THEME_COLORS, type ColorScheme } from './colors'

const css = readFileSync(new URL('../pwa-styles.css', import.meta.url), 'utf8')

function oklchToHex(l: number, c: number, hue: number): string {
  const a = c * Math.cos((hue * Math.PI) / 180)
  const b = c * Math.sin((hue * Math.PI) / 180)
  const lms = [
    l + 0.3963377774 * a + 0.2158037573 * b,
    l - 0.1055613458 * a - 0.0638541728 * b,
    l - 0.0894841775 * a - 1.291485548 * b,
  ].map((v) => v ** 3)
  const [L = 0, M = 0, S = 0] = lms
  const rgb = [
    4.0767416621 * L - 3.3077115913 * M + 0.2309699292 * S,
    -1.2684380046 * L + 2.6097574011 * M - 0.3413193965 * S,
    -0.0041960863 * L - 0.7034186147 * M + 1.707614701 * S,
  ]
  return (
    '#' +
    rgb
      .map((v) => {
        const x = Math.min(1, Math.max(0, v))
        const encoded = x <= 0.0031308 ? 12.92 * x : 1.055 * x ** (1 / 2.4) - 0.055
        return Math.round(encoded * 255).toString(16).padStart(2, '0')
      })
      .join('')
  )
}

function match(pattern: RegExp, what: string): RegExpMatchArray {
  const found = css.match(pattern)
  assert.ok(found, `pwa-styles.css: ${what} not found`)
  return found
}

/** `--background: oklch(L calc(C * var(--neutral-c)) var(--hue))` in the scheme's block. */
function background(scheme: ColorScheme): { l: number; c: number } {
  const block = scheme === 'dark' ? ':root,\\s*\\[data-theme="dark"\\]' : '\\[data-theme="light"\\]'
  const [, l, c] = match(
    new RegExp(
      `${block}\\s*\\{[^}]*?--background: oklch\\(([\\d.]+) calc\\(([\\d.]+) \\* var\\(--neutral-c\\)\\) var\\(--hue\\)\\)`,
    ),
    `${scheme} --background`,
  )
  return { l: Number(l), c: Number(c) }
}

describe('THEME_COLORS', () => {
  for (const { id } of PALETTES) {
    for (const scheme of ['dark', 'light'] as const) {
      it(`matches --background for ${id} ${scheme}`, () => {
        const [, hue] = match(
          new RegExp(`\\[data-palette="${id}"\\] \\{ --compio-hue: ([\\d.]+); \\}`),
          `${id} hue`,
        )
        const [, neutralC] = match(
          new RegExp(
            `:root\\[data-palette="${id}"\\]\\[data-theme="${scheme}"\\] \\{[^}]*?--compio-neutral-c: ([\\d.]+);`,
          ),
          `${id} ${scheme} neutral chroma`,
        )
        const { l, c } = background(scheme)
        assert.strictEqual(
          THEME_COLORS[id][scheme],
          oklchToHex(l, c * Number(neutralC), Number(hue)),
        )
      })
    }
  }
})
