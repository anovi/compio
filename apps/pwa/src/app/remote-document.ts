import { Transaction } from '@codemirror/state'
import type { EditorView } from '@codemirror/view'
import type { DocumentRecord } from '../documents'
import type { AppContext } from './app-context'
import { remoteChange } from './persist-document'

type RemoteVersion = { content: string; deleted: boolean }

/**
 * Decides whether sync may replace a local document with the server's
 * version (proposal §7.4). Other documents always can. The open one only if
 * the editor holds exactly what is stored, i.e. the user has no unsaved
 * typing; then the editor is updated in the same tick, so no keystroke can
 * land in between. A document deleted elsewhere stays while it is open.
 */
export function canApplyRemote(
  ctx: Pick<AppContext, 'session' | 'ui'>,
  id: string,
  local: DocumentRecord | null,
  remote: RemoteVersion,
): boolean {
  const editor = ctx.ui.editor
  if (!editor || id !== ctx.session.getActiveDocumentId()) return true
  if (remote.deleted) return false
  if (ctx.ui.persistence?.hasPendingSave()) return false
  const stored = local && local.deletedAt == null ? local.content : ''
  if (editor.getDocument() !== stored) return false
  replaceEditorText(editor.view, remote.content)
  return true
}

/**
 * Replaces only the part that differs, so the cursor and scroll position stay
 * put where the text didn't change. Not undoable, and not saved again.
 */
export function replaceEditorText(view: EditorView, next: string): void {
  const current = view.state.doc.toString()
  if (current === next) return
  let start = 0
  const maxStart = Math.min(current.length, next.length)
  while (start < maxStart && current.charCodeAt(start) === next.charCodeAt(start)) start++
  let end = 0
  const maxEnd = maxStart - start
  while (end < maxEnd && current.charCodeAt(current.length - 1 - end) === next.charCodeAt(next.length - 1 - end)) end++
  view.dispatch({
    changes: { from: start, to: current.length - end, insert: next.slice(start, next.length - end) },
    annotations: [Transaction.addToHistory.of(false), remoteChange.of(true)],
  })
}
