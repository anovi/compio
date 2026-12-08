// Combines the website and the app into one static site for the Worker:
//   apps/website/dist/** → deploy/dist/
//   apps/pwa/dist/**     → deploy/dist/app/
// The service worker and the manifest move to the origin root (they only
// contain absolute URLs), and deploy/_headers is added.
import fs from 'node:fs'
import path from 'node:path'

const deployDir = import.meta.dirname
const root = path.resolve(deployDir, '..')
const out = path.join(deployDir, 'dist')
const websiteDist = path.join(root, 'apps/website/dist')
const appDist = path.join(root, 'apps/pwa/dist')

/** App files served from the origin root instead of `/app/`. */
const ROOT_FILES = ['sw.js', 'manifest.webmanifest']

function fail(message) {
  console.error(`assemble: ${message}`)
  process.exit(1)
}

/** Lists files under `dir` as POSIX paths relative to it. */
function listFiles(dir, prefix = '') {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const rel = prefix ? `${prefix}/${entry.name}` : entry.name
    return entry.isDirectory() ? listFiles(path.join(dir, entry.name), rel) : [rel]
  })
}

for (const dir of [websiteDist, appDist]) {
  if (!fs.existsSync(dir)) fail(`${path.relative(root, dir)} is missing; run npm run build first`)
}

const websiteFiles = listFiles(websiteDist)
// Build metadata that isn't meant to be served.
const appFiles = listFiles(appDist).filter((file) => !file.endsWith('.tsbuildinfo'))

for (const file of ROOT_FILES) {
  if (!appFiles.includes(file)) fail(`apps/pwa/dist/${file} is missing`)
}

// Map every file to its served path and refuse to let one output overwrite the other.
const targets = new Map()
const add = (servedPath, source) => {
  const existing = targets.get(servedPath)
  if (existing) fail(`/${servedPath} is produced by both ${existing} and ${source}`)
  targets.set(servedPath, source)
}
for (const file of websiteFiles) add(file, `apps/website/dist/${file}`)
for (const file of appFiles) {
  add(ROOT_FILES.includes(file) ? file : `app/${file}`, `apps/pwa/dist/${file}`)
}
add('_headers', 'deploy/_headers')

fs.rmSync(out, { recursive: true, force: true })
for (const [servedPath, source] of targets) {
  const dest = path.join(out, servedPath)
  fs.mkdirSync(path.dirname(dest), { recursive: true })
  fs.copyFileSync(path.join(root, source), dest)
}

console.log(`assemble: wrote ${targets.size} files to ${path.relative(root, out)}`)
