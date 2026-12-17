import { createIndexedDbDocumentStorage, type DocumentRecord, type DocumentStorage } from './storage'

export type DocumentSummary = {
  id: string
  title: string
  createdAt: number
  updatedAt: number
}

export type DocumentRepositoryDeps = {
  storage?: DocumentStorage
  now?: () => number
  createId?: () => string
}

/** A document as the server has it (see src/sync). */
export type RemoteDocumentData = {
  id: string
  revision: number
  deleted: boolean
  content: string
  title: string
  createdAt: number
  updatedAt: number
}

const LAST_OPEN_DOCUMENT_META_KEY = 'lastOpenDocumentId'
/** The account this device's documents are synced with; empty = none. */
const SYNC_USER_META_KEY = 'syncUserId'
/** `{ [id]: revision }` of synced documents removed locally to free space. */
const EVICTED_META_KEY = 'evictedDocuments'
const MAX_EVICTION_ATTEMPTS = 3
const MAX_TITLE_LENGTH = 72
type NormalizedDocument = DocumentRecord & { title: string }

export function isQuotaExceededError(error: unknown): boolean {
  if (!(error instanceof DOMException)) return false
  return error.name === 'QuotaExceededError' || error.code === 22 || error.code === 1014
}

/** Has local changes that still need pushing. Records from before sync are dirty. */
export function isDirty(record: DocumentRecord): boolean {
  return record.dirty !== false
}

export function isTombstone(record: DocumentRecord): boolean {
  return record.deletedAt != null
}

export function isSynced(record: DocumentRecord): boolean {
  return record.syncedRevision != null
}

/** True when nothing changed the record since `snapshot` was read. */
function sameState(current: DocumentRecord | null, snapshot: DocumentRecord | null): boolean {
  if (current === null || snapshot === null) return current === snapshot
  return (
    current.content === snapshot.content &&
    (current.deletedAt ?? null) === (snapshot.deletedAt ?? null) &&
    isDirty(current) === isDirty(snapshot) &&
    (current.syncedRevision ?? null) === (snapshot.syncedRevision ?? null)
  )
}

function randomId(): string {
  return crypto.randomUUID()
}

export class DocumentRepository {
  private readonly storage: DocumentStorage
  private readonly now: () => number
  private readonly createId: () => string
  private readonly changeListeners = new Set<() => void>()

  constructor(deps: DocumentRepositoryDeps = {}) {
    this.storage = deps.storage ?? createIndexedDbDocumentStorage()
    this.now = deps.now ?? Date.now
    this.createId = deps.createId ?? randomId
  }

  /** Called after every local edit, creation or deletion (not after sync writes). */
  onLocalChange(listener: () => void): () => void {
    this.changeListeners.add(listener)
    return () => this.changeListeners.delete(listener)
  }

  async getDocument(id: string): Promise<NormalizedDocument | null> {
    const doc = await this.storage.getDocument(id)
    if (doc === null || isTombstone(doc)) return null
    return this.normalizeDocument(doc)
  }

  async ensureDocument(id: string): Promise<NormalizedDocument> {
    const existing = await this.getDocument(id)
    if (existing !== null) return existing
    return this.createDocument({ id })
  }

  async createDocument(options: { id?: string; content?: string } = {}): Promise<NormalizedDocument> {
    return this.writeLocal(options.id ?? this.createId(), options.content ?? '')
  }

  async saveDocument(input: { id: string; content: string }): Promise<NormalizedDocument> {
    return this.writeLocal(input.id, input.content)
  }

  /**
   * Synced documents become tombstones, so the deletion reaches the server;
   * never-synced ones are removed right away.
   */
  async deleteDocument(id: string): Promise<void> {
    let changed = false
    await this.storage.updateDocument(id, (current) => {
      if (current === null) return undefined
      changed = true
      if (!isSynced(current)) return null
      if (isTombstone(current)) return undefined
      return { ...current, content: '', title: '', deletedAt: this.now(), dirty: true }
    })
    if (changed) this.notifyLocalChange()
  }

  async listDocumentsByUpdatedDesc(): Promise<DocumentSummary[]> {
    const docs = await this.storage.listDocuments()
    return docs
      .filter((doc) => !isTombstone(doc))
      .map((doc) => this.normalizeDocument(doc))
      .sort((a, b) => b.updatedAt - a.updatedAt)
      .map(({ id, title, createdAt, updatedAt }) => ({ id, title, createdAt, updatedAt }))
  }

  /**
   * Frees space by removing the least recently edited document from this
   * device only. While synced with an account, only documents whose latest
   * version is on the server are removed, and never as a deletion that would
   * reach the server. Without an account, any document can go, as before sync.
   */
  async deleteOldestDocument(): Promise<DocumentSummary | null> {
    const all = (await this.storage.listDocuments()).filter((doc) => !isTombstone(doc))
    const backedUp = all.filter((doc) => isSynced(doc) && !isDirty(doc))
    const candidates = backedUp.length > 0 ? backedUp : (await this.getSyncUserId()) ? [] : all
    if (candidates.length === 0) return null
    candidates.sort((a, b) => a.updatedAt - b.updatedAt)
    const oldest = this.normalizeDocument(candidates[0])
    await this.storage.deleteDocument(oldest.id)
    if (isSynced(oldest)) {
      const evicted = await this.getEvictedRevisions()
      evicted[oldest.id] = oldest.syncedRevision!
      await this.storage.setMeta(EVICTED_META_KEY, JSON.stringify(evicted))
    }
    return {
      id: oldest.id,
      title: oldest.title,
      createdAt: oldest.createdAt,
      updatedAt: oldest.updatedAt,
    }
  }

  async getLastOpenDocumentId(): Promise<string | null> {
    return this.storage.getMeta(LAST_OPEN_DOCUMENT_META_KEY)
  }

  async setLastOpenDocumentId(id: string): Promise<void> {
    await this.storage.setMeta(LAST_OPEN_DOCUMENT_META_KEY, id)
  }

  // ---------------------------------------------------------------------------
  // Sync (src/sync/sync-engine.ts)

  /** Every record, tombstones included. */
  async listForSync(): Promise<DocumentRecord[]> {
    return this.storage.listDocuments()
  }

  async getSyncUserId(): Promise<string | null> {
    const value = await this.storage.getMeta(SYNC_USER_META_KEY)
    return value ? value : null
  }

  /**
   * Binds this device's documents to `userId` before its first sync.
   * Documents without an account are adopted and will be uploaded. If another
   * account's documents are still here (its session ended without signing
   * out), those already on that account's server are removed from the device;
   * unsynced changes are kept as this device's documents.
   */
  async bindToAccount(userId: string): Promise<void> {
    const bound = await this.getSyncUserId()
    if (bound === userId) return
    const previousAccount = bound !== null
    for (const doc of await this.storage.listDocuments()) {
      await this.storage.updateDocument(doc.id, (current) => {
        if (current === null) return undefined
        if (isTombstone(current)) return null
        if (previousAccount && isSynced(current) && !isDirty(current)) return null
        return { ...current, syncedRevision: null, dirty: true, deletedAt: null }
      })
    }
    await this.storage.setMeta(EVICTED_META_KEY, '{}')
    await this.storage.setMeta(SYNC_USER_META_KEY, userId)
  }

  /**
   * Unbinds the device from its account when the user signs out.
   * `keep`: the documents stay as this device's own (unsynced) documents.
   * Otherwise every document is removed from the device.
   */
  async releaseAccount(options: { keep: boolean }): Promise<void> {
    for (const doc of await this.storage.listDocuments()) {
      await this.storage.updateDocument(doc.id, (current) => {
        if (current === null) return undefined
        if (!options.keep || isTombstone(current)) return null
        return { ...current, syncedRevision: null, dirty: true, deletedAt: null }
      })
    }
    if (!options.keep) await this.storage.setMeta(LAST_OPEN_DOCUMENT_META_KEY, '')
    await this.storage.setMeta(EVICTED_META_KEY, '{}')
    await this.storage.setMeta(SYNC_USER_META_KEY, '')
  }

  /** Documents with changes not on the server yet (deletions included). */
  async countUnsynced(): Promise<number> {
    return (await this.storage.listDocuments()).filter(isDirty).length
  }

  async getEvictedRevisions(): Promise<Record<string, number>> {
    try {
      const parsed: unknown = JSON.parse((await this.storage.getMeta(EVICTED_META_KEY)) ?? '{}')
      return parsed && typeof parsed === 'object' ? (parsed as Record<string, number>) : {}
    } catch {
      return {}
    }
  }

  /**
   * Stores the server's version, unless the record changed since `snapshot`
   * was read (then the next sync deals with it). A deleted remote removes the
   * local record. Resolves to whether it was applied.
   */
  async applyRemote(remote: RemoteDocumentData, snapshot: DocumentRecord | null): Promise<boolean> {
    let applied = false
    await this.storage.updateDocument(remote.id, (current) => {
      if (!sameState(current, snapshot)) return undefined
      applied = true
      if (remote.deleted) return null
      return {
        id: remote.id,
        content: remote.content,
        title: remote.title,
        createdAt: remote.createdAt,
        updatedAt: remote.updatedAt,
        syncedRevision: remote.revision,
        dirty: false,
        deletedAt: null,
      }
    })
    if (applied) await this.forgetEvicted(remote.id)
    return applied
  }

  /**
   * After a successful push of `pushed` at `revision`. The record is clean
   * only if it still holds what was pushed; if the user kept typing, it stays
   * dirty, now based on the new revision.
   */
  async markSynced(id: string, revision: number, pushed: { content: string; deleted: boolean }): Promise<void> {
    await this.storage.updateDocument(id, (current) => {
      if (current === null) return undefined
      const unchanged = pushed.deleted ? isTombstone(current) : !isTombstone(current) && current.content === pushed.content
      if (unchanged && pushed.deleted) return null
      return { ...current, syncedRevision: revision, dirty: unchanged ? false : current.dirty ?? true }
    })
  }

  /** Bases the local changes on `revision`, so they are pushed over it. */
  async rebase(id: string, revision: number): Promise<void> {
    await this.storage.updateDocument(id, (current) =>
      current === null ? undefined : { ...current, syncedRevision: revision, dirty: true },
    )
  }

  /** Saves the server's version of a conflicting document as a new document. */
  async createConflictCopy(remote: RemoteDocumentData, title: string): Promise<string> {
    const id = this.createId()
    await this.storage.putDocument({
      id,
      content: remote.content,
      title,
      createdAt: remote.createdAt,
      updatedAt: remote.updatedAt,
      syncedRevision: null,
      dirty: true,
      deletedAt: null,
    })
    return id
  }

  private async forgetEvicted(id: string): Promise<void> {
    const evicted = await this.getEvictedRevisions()
    if (!(id in evicted)) return
    delete evicted[id]
    await this.storage.setMeta(EVICTED_META_KEY, JSON.stringify(evicted))
  }

  // ---------------------------------------------------------------------------

  /**
   * Writes local content atomically, keeping the record's sync state, so a
   * sync finishing at the same moment can't be overwritten with stale state.
   * Writing to a tombstone brings the document back.
   */
  private async writeLocal(id: string, content: string): Promise<NormalizedDocument> {
    let attempts = 0
    while (true) {
      try {
        let written: NormalizedDocument | null = null
        await this.storage.updateDocument(id, (current) => {
          const now = this.now()
          written = {
            id,
            content,
            title: buildDocumentTitle(content),
            createdAt: current && !isTombstone(current) ? current.createdAt : now,
            updatedAt: now,
            syncedRevision: current?.syncedRevision ?? null,
            dirty: true,
            deletedAt: null,
          }
          return written
        })
        this.notifyLocalChange()
        return written!
      } catch (error) {
        if (!isQuotaExceededError(error) || attempts >= MAX_EVICTION_ATTEMPTS) throw error
        const deleted = await this.deleteOldestDocument()
        if (deleted === null) throw error
        attempts += 1
      }
    }
  }

  private notifyLocalChange(): void {
    for (const listener of this.changeListeners) listener()
  }

  private normalizeDocument(document: DocumentRecord): NormalizedDocument {
    const title = document.title?.trim()
    if (title && title.length > 0) return { ...document, title }
    return { ...document, title: buildDocumentTitle(document.content) }
  }
}

export function buildDocumentTitle(content: string): string {
  for (const line of content.split(/\r?\n/)) {
    const trimmed = line.trim()
    if (trimmed.length === 0) continue
    if (trimmed.length <= MAX_TITLE_LENGTH) return trimmed
    return `${trimmed.slice(0, MAX_TITLE_LENGTH - 1).trimEnd()}…`
  }
  return 'Untitled'
}
