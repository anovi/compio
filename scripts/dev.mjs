// Starts every dev server, with the website and the app on free ports so that
// several worktrees can run `npm run dev` at once. The ports reach both
// configs through scripts/dev-ports.ts. Open the website's address: it serves
// the landing page at `/` and proxies `/app/` to the app's dev server.
import { spawn } from 'node:child_process'
import net from 'node:net'

/** Resolves to true when something accepts connections on `host:port`. */
function answers(host, port) {
  return new Promise((resolve) => {
    const socket = net.connect({ host, port })
    socket.setTimeout(500)
    socket.once('connect', () => { socket.destroy(); resolve(true) })
    socket.once('timeout', () => { socket.destroy(); resolve(false) })
    socket.once('error', () => resolve(false))
  })
}

/**
 * Resolves when nothing uses `port`. Binding alone isn't enough: macOS lets a
 * new server bind a port another one already listens on, for example over
 * IPv6 next to an IPv4 listener.
 */
async function isFree(port) {
  if ((await answers('127.0.0.1', port)) || (await answers('::1', port))) return false
  return new Promise((resolve) => {
    const server = net.createServer()
    server.once('error', () => resolve(false))
    server.listen(port, () => server.close(() => resolve(true)))
  })
}

async function firstFreePort(start, taken = []) {
  for (let port = start; port < start + 100; port++) {
    if (!taken.includes(port) && (await isFree(port))) return port
  }
  throw new Error(`dev: no free port in ${start}–${start + 99}`)
}

const websitePort = await firstFreePort(4321)
const appPort = await firstFreePort(5173, [websitePort])

console.log(`\n  Compio dev: http://localhost:${websitePort}/  (app dev server on ${appPort})\n`)

const workspaces = ['calculator', 'web-ui', 'editor', 'pwa', 'website']
const child = spawn(
  'npx',
  [
    'concurrently',
    '-n',
    workspaces.join(','),
    ...workspaces.map((name) => `npm run dev --workspace=@compio/${name}`),
  ],
  {
    stdio: 'inherit',
    env: {
      ...process.env,
      COMPIO_WEBSITE_PORT: String(websitePort),
      COMPIO_APP_PORT: String(appPort),
    },
  },
)
child.on('exit', (code, signal) => {
  if (signal) process.kill(process.pid, signal)
  else process.exit(code ?? 0)
})
