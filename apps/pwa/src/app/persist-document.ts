import { EditorView } from 'codemirror'
import { Annotation, type Extension } from '@codemirror/state'

import type { AppContext } from '.'

/** Marks editor changes that came from sync; they are already stored. */
export const remoteChange = Annotation.define<boolean>()

const SAVE_DELAY_MS = 120

export type DocumentPersistence = {
  extension: Extension
  /** An edit is waiting for its debounced save. */
  hasPendingSave(): boolean
  /** Saves a pending edit now. */
  flush(): Promise<void>
}

export function createDocumentPersistence(ctx: Pick<AppContext, 'session'>): DocumentPersistence {
  let persistTimer: ReturnType<typeof setTimeout> | null = null
  let pendingContent: (() => string) | null = null

  const save = async () => {
    if (persistTimer !== null) clearTimeout(persistTimer)
    persistTimer = null
    const read = pendingContent
    pendingContent = null
    if (read === null) return
    await ctx.session.saveActiveDocument(read()).catch((error) => {
      console.warn('Failed to persist document:', error)
    })
  }

  const extension = EditorView.updateListener.of((update) => {
    if (!update.docChanged) return
    if (update.transactions.every((tr) => tr.annotation(remoteChange))) return
    const state = update.state
    pendingContent = () => state.doc.toString()
    if (persistTimer !== null) clearTimeout(persistTimer)
    persistTimer = setTimeout(() => void save(), SAVE_DELAY_MS)
  })

  return {
    extension,
    hasPendingSave: () => pendingContent !== null,
    flush: save,
  }
}
