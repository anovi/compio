import {
  buildDocumentTitle,
  isDirty,
  isSynced,
  isTombstone,
  type DocumentRecord,
  type DocumentRepository,
} from '../documents'
import type { PushRequest, RemoteDocument, RemoteEntry, SyncRemote } from './sync-remote'

/** The repository methods sync uses. */
export type SyncStore = Pick<
  DocumentRepository,
  | 'listForSync'
  | 'getEvictedRevisions'
  | 'applyRemote'
  | 'markSynced'
  | 'rebase'
  | 'createConflictCopy'
>

export type SyncEngineDeps = {
  store: SyncStore
  remote: SyncRemote
  /**
   * Whether a local, dirty record may be uploaded. Used to keep the starter
   * document on the device until the user edits it.
   */
  canPush?: (record: DocumentRecord) => boolean
  /**
   * Called synchronously right before the server's version replaces a local
   * record (`local` is null if there is none). Returning false skips it for
   * now. The app uses this to update the open document in the editor, or to
   * hold off while the user has unsaved typing.
   */
  beforeApplyRemote?: (id: string, local: DocumentRecord | null, remote: RemoteDocument) => boolean
  /** Uploads so far, for a "Syncing 3 of 40" indicator. */
  onProgress?: (done: number, total: number) => void
  now?: () => number
}

export type SyncRunResult = {
  /** Server versions stored locally (new, changed or deleted documents). */
  pulled: string[]
  pushed: number
  /** Conflicted copies created. */
  conflicts: number
  /** A push was rejected because the server moved on: run again. */
  needsRerun: boolean
}

/** Documents larger than this stay on the device (server limit, 1 MiB). */
export const MAX_CONTENT_BYTES = 1024 * 1024
const FETCH_BATCH_SIZE = 50
const PUSH_CONCURRENCY = 4

const utf8 = new TextEncoder()

export function contentFitsServer(content: string): boolean {
  // A UTF-8 character is at most 3 bytes per UTF-16 unit; only measure when it could matter.
  return content.length * 3 <= MAX_CONTENT_BYTES || utf8.encode(content).length <= MAX_CONTENT_BYTES
}

type Plan = {
  /** Clean or missing locally, newer on the server: take the server's version. */
  pull: { id: string; local: DocumentRecord | null }[]
  /** Changed on both sides since the last sync. */
  conflicts: DocumentRecord[]
}

/**
 * One sync run (docs/accounts-and-sync-proposal.md §7): read the server's
 * list, take newer server versions, resolve conflicts by keeping both
 * versions, then push every local change with a compare-and-set.
 */
export class SyncEngine {
  private readonly store: SyncStore
  private readonly remote: SyncRemote
  private readonly canPush: (record: DocumentRecord) => boolean
  private readonly beforeApplyRemote: NonNullable<SyncEngineDeps['beforeApplyRemote']>
  private readonly onProgress: NonNullable<SyncEngineDeps['onProgress']>
  private readonly now: () => number

  constructor(deps: SyncEngineDeps) {
    this.store = deps.store
    this.remote = deps.remote
    this.canPush = deps.canPush ?? (() => true)
    this.beforeApplyRemote = deps.beforeApplyRemote ?? (() => true)
    this.onProgress = deps.onProgress ?? (() => {})
    this.now = deps.now ?? Date.now
  }

  async run(): Promise<SyncRunResult> {
    const result: SyncRunResult = { pulled: [], pushed: 0, conflicts: 0, needsRerun: false }

    const manifest = new Map((await this.remote.listManifest()).map((entry) => [entry.id, entry]))
    const local = await this.store.listForSync()
    const evicted = await this.store.getEvictedRevisions()
    const plan = planRun(manifest, local, evicted)

    const ids = [...plan.pull.map((item) => item.id), ...plan.conflicts.map((doc) => doc.id)]
    const remoteDocs = await this.fetch(ids)

    for (const { id, local: snapshot } of plan.pull) {
      const remote = remoteDocs.get(id)
      if (remote && (await this.apply(remote, snapshot))) result.pulled.push(id)
    }
    for (const snapshot of plan.conflicts) {
      const remote = remoteDocs.get(snapshot.id)
      if (remote) await this.resolveConflict(snapshot, remote, result)
    }

    await this.pushAll(manifest, result)
    return result
  }

  private async fetch(ids: string[]): Promise<Map<string, RemoteDocument>> {
    const docs = new Map<string, RemoteDocument>()
    for (let i = 0; i < ids.length; i += FETCH_BATCH_SIZE) {
      for (const doc of await this.remote.fetchDocuments(ids.slice(i, i + FETCH_BATCH_SIZE))) {
        docs.set(doc.id, doc)
      }
    }
    return docs
  }

  private async apply(remote: RemoteDocument, snapshot: DocumentRecord | null): Promise<boolean> {
    if (!this.beforeApplyRemote(remote.id, snapshot, remote)) return false
    return this.store.applyRemote(remote, snapshot)
  }

  /**
   * §7.3: the local version keeps the ID, the server's becomes a conflicted
   * copy. Edits win over deletions, on either side.
   */
  private async resolveConflict(local: DocumentRecord, remote: RemoteDocument, result: SyncRunResult): Promise<void> {
    if (isTombstone(local)) {
      // Deleted here. If it was edited there, the edit wins; if deleted there
      // too, applying the server's version removes the tombstone.
      if (await this.apply(remote, local)) result.pulled.push(remote.id)
      return
    }
    if (remote.deleted || remote.content === local.content) {
      // Deleted there but edited here: push the edit over the deletion.
      // Same text on both sides: nothing to keep, just catch up.
      if (remote.deleted) await this.store.rebase(local.id, remote.revision)
      else await this.store.markSynced(local.id, remote.revision, { content: local.content, deleted: false })
      return
    }
    await this.store.createConflictCopy(remote, conflictTitle(remote, this.now()))
    await this.store.rebase(local.id, remote.revision)
    result.conflicts += 1
  }

  private async pushAll(manifest: Map<string, RemoteEntry>, result: SyncRunResult): Promise<void> {
    const queue = (await this.store.listForSync()).filter((doc) => {
      // Synced and clean, but gone from the server (purged): upload it again.
      const needsPush = isDirty(doc) || (isSynced(doc) && !manifest.has(doc.id))
      if (!needsPush) return false
      if (isTombstone(doc)) return true
      return this.canPush(doc) && contentFitsServer(doc.content)
    })
    const total = queue.length
    if (total === 0) return
    let done = 0
    this.onProgress(done, total)

    const worker = async () => {
      for (let doc = queue.shift(); doc; doc = queue.shift()) {
        const request = toPushRequest(doc)
        const response = await this.remote.push(request)
        if (response.status === 'ok') {
          await this.store.markSynced(doc.id, response.revision, { content: request.content, deleted: request.deleted })
          result.pushed += 1
        } else {
          // Changed on the server since the manifest was read.
          result.needsRerun = true
        }
        this.onProgress(++done, total)
      }
    }
    await Promise.all(Array.from({ length: Math.min(PUSH_CONCURRENCY, total) }, worker))
  }
}

function planRun(
  manifest: Map<string, RemoteEntry>,
  local: DocumentRecord[],
  evicted: Record<string, number>,
): Plan {
  const plan: Plan = { pull: [], conflicts: [] }
  const localById = new Map(local.map((doc) => [doc.id, doc]))

  for (const remote of manifest.values()) {
    const doc = localById.get(remote.id) ?? null
    if (doc === null) {
      // New on the server. Skip deletions, and documents removed here to free
      // space unless they changed since.
      if (!remote.deleted && evicted[remote.id] !== remote.revision) plan.pull.push({ id: remote.id, local: null })
      continue
    }
    const base = doc.syncedRevision ?? null
    if (base === remote.revision) continue // Up to date; pushed below if dirty.
    if (isDirty(doc)) plan.conflicts.push(doc)
    else plan.pull.push({ id: doc.id, local: doc })
  }
  return plan
}

function toPushRequest(doc: DocumentRecord): PushRequest {
  const deleted = isTombstone(doc)
  return {
    id: doc.id,
    baseRevision: doc.syncedRevision ?? null,
    content: deleted ? '' : doc.content,
    title: deleted ? '' : doc.title?.trim() ?? '',
    createdAt: doc.createdAt,
    updatedAt: doc.updatedAt,
    deleted,
  }
}

const pad = (value: number) => String(value).padStart(2, '0')

/** `<title> (conflicted copy 2026-12-17 14:05)`, in local time. */
export function conflictTitle(remote: RemoteDocument, now: number): string {
  const date = new Date(now)
  const stamp = `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}`
  const title = remote.title.trim() || buildDocumentTitle(remote.content)
  return `${title} (conflicted copy ${stamp})`
}
