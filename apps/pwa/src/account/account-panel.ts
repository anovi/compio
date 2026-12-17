import type { SyncStatus } from '../sync'
import type { AccountSync } from './account-sync'
import type { AuthService, AuthState, AuthUser } from './auth-service'
import { confirmSignOut } from './sign-out-dialog'

/** Re-render "Synced · 2 min ago" this often. */
const STATUS_REFRESH_MS = 30_000

/**
 * The account area at the bottom of the document drawer: a Google sign-in
 * button when signed out; the account, sync status and a sign-out button when
 * signed in.
 */
export function mountAccountPanel(container: HTMLElement, auth: AuthService, sync: AccountSync): void {
  let busy = false
  let statusLine: HTMLElement | null = null

  const renderStatus = () => {
    if (statusLine) statusLine.replaceChildren(...statusContent(sync.status, () => sync.syncNow()))
  }

  const render = (state: AuthState) => {
    statusLine = null
    container.hidden = state.status === 'unavailable' || state.status === 'loading'
    switch (state.status) {
      case 'unavailable':
      case 'loading':
        container.replaceChildren()
        return
      case 'signed-out':
        container.replaceChildren(signedOutView(state.error))
        return
      case 'signed-in':
        container.replaceChildren(signedInView(state.user))
        return
    }
  }

  const run = async (button: HTMLButtonElement, action: () => Promise<void>) => {
    if (busy) return
    busy = true
    button.disabled = true
    try {
      await action()
    } finally {
      busy = false
      // The view may have been replaced meanwhile; this only matters if not.
      button.disabled = false
    }
  }

  function signedOutView(error: string | undefined): HTMLElement {
    const view = element('div', 'account-panel__signed-out')

    const text = element('p', 'account-panel__text')
    text.textContent =
      'Sign in to back up your documents and open them on your other devices. ' +
      'Documents on this device will be added to your account.'

    const button = element('button', 'account-panel__google')
    button.type = 'button'
    button.append(googleLogo(), 'Continue with Google')
    button.addEventListener('click', () => void run(button, () => auth.signInWithGoogle()))

    view.append(text, button)
    if (error) {
      const message = element('p', 'account-panel__error')
      message.setAttribute('role', 'alert')
      message.textContent = error
      view.append(message)
    }
    return view
  }

  function signedInView(user: AuthUser): HTMLElement {
    const view = element('div', 'account-panel__signed-in')

    const identity = element('div', 'account-panel__identity')
    const primary = element('span', 'account-panel__name')
    primary.textContent = user.name ?? user.email ?? 'Signed in'
    identity.append(primary)
    if (user.name && user.email) {
      const secondary = element('span', 'account-panel__email')
      secondary.textContent = user.email
      identity.append(secondary)
    }
    statusLine = element('span', 'account-panel__status')
    statusLine.setAttribute('aria-live', 'polite')
    identity.append(statusLine)
    renderStatus()

    const signOut = element('button', 'account-panel__sign-out')
    signOut.type = 'button'
    signOut.textContent = 'Sign out'
    signOut.addEventListener('click', () =>
      void run(signOut, async () => {
        signOut.textContent = 'Syncing…'
        try {
          const { unsynced } = await sync.prepareSignOut()
          const choice = await confirmSignOut({ unsynced })
          if (choice) await sync.signOut({ keep: choice === 'keep' })
        } finally {
          signOut.textContent = 'Sign out'
        }
      }),
    )

    view.append(avatar(user), identity, signOut)
    return view
  }

  auth.subscribe(render)
  sync.subscribe(renderStatus)
  setInterval(renderStatus, STATUS_REFRESH_MS)
}

function statusContent(status: SyncStatus | null, retry: () => void): (string | Node)[] {
  if (status === null) return []
  switch (status.state) {
    case 'syncing':
      return [
        status.progress && status.progress.total > 1
          ? `Syncing ${status.progress.done} of ${status.progress.total}…`
          : 'Syncing…',
      ]
    case 'idle':
      return [status.lastSyncAt === null ? 'Not synced yet' : `Synced · ${timeAgo(status.lastSyncAt)}`]
    case 'offline':
      return ['Offline · changes are saved on this device']
    case 'error': {
      const button = element('button', 'account-panel__retry')
      button.type = 'button'
      button.textContent = 'Retry'
      button.title = status.message
      button.addEventListener('click', retry)
      return ['Sync failed · ', button]
    }
  }
}

function timeAgo(time: number): string {
  const minutes = Math.floor((Date.now() - time) / 60_000)
  if (minutes < 1) return 'just now'
  if (minutes < 60) return `${minutes} min ago`
  const hours = Math.floor(minutes / 60)
  if (hours < 24) return `${hours} h ago`
  return new Date(time).toLocaleDateString()
}

function element<K extends keyof HTMLElementTagNameMap>(tag: K, className: string): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag)
  node.className = className
  return node
}

function avatar(user: AuthUser): HTMLElement {
  const wrapper = element('span', 'account-panel__avatar')
  wrapper.setAttribute('aria-hidden', 'true')
  const initial = (user.name ?? user.email ?? '?').trim().charAt(0).toUpperCase()
  wrapper.textContent = initial
  if (user.avatarUrl) {
    const img = element('img', 'account-panel__avatar-image')
    img.alt = ''
    img.referrerPolicy = 'no-referrer'
    img.src = user.avatarUrl
    img.addEventListener('load', () => wrapper.replaceChildren(img))
  }
  return wrapper
}

/** The multicolour "G", as Google's branding guidelines ask for. */
function googleLogo(): SVGSVGElement {
  const ns = 'http://www.w3.org/2000/svg'
  const svg = document.createElementNS(ns, 'svg')
  svg.setAttribute('viewBox', '0 0 48 48')
  svg.setAttribute('aria-hidden', 'true')
  svg.setAttribute('class', 'account-panel__google-logo')
  const paths: [string, string][] = [
    ['#EA4335', 'M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z'],
    ['#4285F4', 'M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z'],
    ['#FBBC05', 'M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z'],
    ['#34A853', 'M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z'],
  ]
  for (const [fill, d] of paths) {
    const path = document.createElementNS(ns, 'path')
    path.setAttribute('fill', fill)
    path.setAttribute('d', d)
    svg.append(path)
  }
  return svg
}
