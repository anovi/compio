import { isMobileDevice } from '@compio/web-ui'
import type { DrawerDocument } from '../drawer'
import type { AppContext } from './app-context'
import { captureDiscardedSheet } from './discard-sheet'

export type DocumentActions = {
  listForDrawer(): Promise<DrawerDocument[]>
  open(id: string): Promise<void>
  create(): Promise<void>
  /** Shows the most recent document, or a new empty one if there is none. */
  openLatestOrNew(): Promise<void>
  setupHashNavigation(): void
}

export function createDocumentActions(ctx: AppContext): DocumentActions {
  return {
    async listForDrawer() {
      const docs = await ctx.session.listDocuments()
      const active = ctx.session.getActiveDocumentId()
      return docs.map((doc) => ({ ...doc, isActive: doc.id === active }))
    },

    async open(id) {
      // Save typing in the current document before switching away from it.
      await ctx.ui.persistence?.flush()
      const doc = await ctx.session.openDocument(id)
      ctx.ui.editor?.setDocument(doc.content)
      if (!isMobileDevice()) ctx.ui.editor?.view.focus()
    },

    async create() {
      const editor = ctx.ui.editor
      const mobile = isMobileDevice()
      // Mobile only: the old document flies away as a discarded sheet while the
      // new one is already in place underneath. Blurring hides the keyboard.
      const sheet = mobile && editor ? captureDiscardedSheet(editor.view) : null
      if (mobile) editor?.view.contentDOM.blur()

      try {
        await ctx.ui.persistence?.flush()
        const doc = await ctx.session.createAndOpenDocument()
        editor?.setDocument(doc.content)
      } catch (error) {
        sheet?.remove()
        throw error
      }
      ctx.ui.drawer?.close()
      sheet?.discard()
      if (!mobile) editor?.view.focus()
    },

    async openLatestOrNew() {
      const [latest] = await ctx.session.listDocuments()
      if (latest) {
        await this.open(latest.id)
        return
      }
      const doc = await ctx.session.createAndOpenDocument('')
      ctx.ui.editor?.setDocument(doc.content)
    },

    setupHashNavigation() {
      ctx.session.onHashNavigation((id) => {
        void this.open(id)
      })
    },
  }
}
