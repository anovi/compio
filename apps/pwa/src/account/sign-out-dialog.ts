export type SignOutChoice = 'keep' | 'remove'

/**
 * Asks whether to keep the documents on this device when signing out
 * (proposal §6.3). Resolves to null when cancelled.
 */
export function confirmSignOut(options: { unsynced: number }): Promise<SignOutChoice | null> {
  const dialog = document.createElement('dialog')
  dialog.className = 'sign-out-dialog'
  dialog.setAttribute('aria-labelledby', 'sign-out-dialog-title')

  const title = document.createElement('h2')
  title.id = 'sign-out-dialog-title'
  title.className = 'sign-out-dialog__title'
  title.textContent = 'Sign out?'

  const text = document.createElement('p')
  text.className = 'sign-out-dialog__text'
  text.textContent =
    'Your documents stay in your account. You can keep a copy on this device, ' +
    'or remove them from it (recommended on a shared device).'

  dialog.append(title, text)

  if (options.unsynced > 0) {
    const warning = document.createElement('p')
    warning.className = 'sign-out-dialog__warning'
    warning.textContent =
      options.unsynced === 1
        ? '1 document has changes that are not synced yet. Removing it from this device loses those changes.'
        : `${options.unsynced} documents have changes that are not synced yet. Removing them from this device loses those changes.`
    dialog.append(warning)
  }

  const actions = document.createElement('div')
  actions.className = 'sign-out-dialog__actions'
  const button = (label: string, value: string, className: string) => {
    const node = document.createElement('button')
    node.type = 'button'
    node.className = className
    node.textContent = label
    node.addEventListener('click', () => dialog.close(value))
    actions.append(node)
    return node
  }
  const keep = button('Keep on this device', 'keep', 'sign-out-dialog__button is-primary')
  button('Remove from this device', 'remove', 'sign-out-dialog__button')
  button('Cancel', '', 'sign-out-dialog__button is-quiet')
  dialog.append(actions)

  document.body.append(dialog)
  return new Promise((resolve) => {
    dialog.addEventListener('close', () => {
      dialog.remove()
      const value = dialog.returnValue
      resolve(value === 'keep' || value === 'remove' ? value : null)
    })
    dialog.showModal()
    keep.focus()
  })
}
