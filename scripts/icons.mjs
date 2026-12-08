// Renders the brand icons into apps/website/public. The website and the app
// share one origin, so this one set at the root serves both (the app links to
// `/favicon.vN.svg` and so on):
//
//   packages/brand/icons/favicon.svg        → favicon.vN.svg, favicon.vN.ico
//   packages/brand/icons/app-icon.svg       → apple-touch-icon and pwa-* PNGs
//   packages/brand/icons/maskable-icon.svg  → maskable-icon PNG
//
// The maskable icon is its own artwork: launchers crop it to circles and
// other shapes, so it needs the same full-bleed background with the marks
// drawn smaller (inside the central 80% safe zone).
//
// Each run bumps ICON_ASSETS_VERSION in packages/brand/icons.js and gives the
// files new names, so browsers and installed apps fetch them again; files of
// earlier versions are removed. Export new SVGs from Figma over the sources,
// then run `npm run icons`. Needs ImageMagick (`brew install imagemagick`).
// Full instructions: docs/icons.md.
import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

const root = path.resolve(import.meta.dirname, '..')
const sourceDir = path.join(root, 'packages/brand/icons')
const versionFile = path.join(root, 'packages/brand/icons.js')
const outDir = path.join(root, 'apps/website/public')

/** Copies at the conventional root URLs, for clients that ask for them without reading the page's links. */
const ROOT_FALLBACKS = { 'favicon.ico': 'favicon.ico', 'apple-touch-icon-180x180.png': 'apple-touch-icon.png' }

/** Sizes inside favicon.ico. */
const ICO_SIZES = [64, 48, 32, 24, 16]

const ICONS = [
  { name: 'favicon.svg', source: 'favicon.svg', copy: true },
  { name: 'favicon.ico', source: 'favicon.svg', ico: ICO_SIZES },
  { name: 'apple-touch-icon-180x180.png', source: 'app-icon.svg', size: 180 },
  { name: 'pwa-64x64.png', source: 'app-icon.svg', size: 64 },
  { name: 'pwa-192x192.png', source: 'app-icon.svg', size: 192 },
  { name: 'pwa-512x512.png', source: 'app-icon.svg', size: 512 },
  { name: 'maskable-icon-512x512.png', source: 'maskable-icon.svg', size: 512 },
]

/** Files from before this script: unversioned or differently named. */
const LEGACY_FILES = ['favicon-for-ico.svg', 'apple-touch-icon.png']

function fail(message) {
  console.error(`icons: ${message}`)
  process.exit(1)
}

function magick(args) {
  execFileSync('magick', args, { stdio: ['ignore', 'ignore', 'inherit'] })
}

/** Density that renders `svg` at 4× `size`, for clean downscaling. */
function densityFor(svgPath, size) {
  const svg = fs.readFileSync(svgPath, 'utf8')
  const width = Number(/<svg[^>]*\bwidth="([\d.]+)"/.exec(svg)?.[1])
  if (!width) fail(`${path.relative(root, svgPath)} needs a numeric width attribute`)
  return String(Math.ceil((96 * 4 * size) / width))
}

function versioned(name, version) {
  const dot = name.lastIndexOf('.')
  return `${name.slice(0, dot)}.v${version}${name.slice(dot)}`
}

/** Matches `name` itself and any `.vN` variant of it. */
function isAnyVersionOf(file, name) {
  const dot = name.lastIndexOf('.')
  const stem = name.slice(0, dot).replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  return new RegExp(`^${stem}(\\.v\\d+)?${name.slice(dot).replace('.', '\\.')}$`).test(file)
}

try {
  execFileSync('magick', ['-version'], { stdio: 'ignore' })
} catch {
  fail('ImageMagick is missing; install it with `brew install imagemagick`')
}

for (const source of new Set(ICONS.map((icon) => icon.source))) {
  if (!fs.existsSync(path.join(sourceDir, source))) fail(`packages/brand/icons/${source} is missing`)
}

const versionSource = fs.readFileSync(versionFile, 'utf8')
const current = Number(/ICON_ASSETS_VERSION = (\d+)/.exec(versionSource)?.[1])
if (!current) fail('ICON_ASSETS_VERSION not found in packages/brand/icons.js')
const version = current + 1

// Render everything first, so a failure leaves the apps untouched.
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'compio-icons-'))
try {
  for (const icon of ICONS) {
    const input = path.join(sourceDir, icon.source)
    const output = path.join(tmp, icon.name)
    if (icon.copy) {
      fs.copyFileSync(input, output)
    } else if (icon.ico) {
      const density = densityFor(input, Math.max(...icon.ico))
      magick(['-background', 'none', '-density', density, input, '-define', `icon:auto-resize=${icon.ico.join(',')}`, output])
    } else {
      const density = densityFor(input, icon.size)
      // -strip and no time chunks keep the output identical across runs.
      magick([
        '-background', 'none', '-density', density, input,
        '-resize', `${icon.size}x${icon.size}`, '-strip',
        '-define', 'png:exclude-chunks=date,time', `png32:${output}`,
      ])
    }
  }

  for (const file of fs.readdirSync(outDir)) {
    if (LEGACY_FILES.includes(file) || ICONS.some((icon) => isAnyVersionOf(file, icon.name))) {
      fs.rmSync(path.join(outDir, file))
    }
  }
  for (const icon of ICONS) {
    fs.copyFileSync(path.join(tmp, icon.name), path.join(outDir, versioned(icon.name, version)))
  }
  for (const [from, to] of Object.entries(ROOT_FALLBACKS)) {
    fs.copyFileSync(path.join(tmp, from), path.join(outDir, to))
  }
} finally {
  fs.rmSync(tmp, { recursive: true, force: true })
}

fs.writeFileSync(versionFile, versionSource.replace(/ICON_ASSETS_VERSION = \d+/, `ICON_ASSETS_VERSION = ${version}`))
console.log(`icons: wrote version ${version} to ${path.relative(root, outDir)}`)
