import type { PushRequest, PushResult, RemoteDocument, RemoteEntry, SyncRemote } from './sync-remote'

/**
 * In-memory server for tests, with the same rules as push_document
 * (supabase/migrations). One instance is one user's account.
 */
export class FakeRemote implements SyncRemote {
  readonly rows = new Map<string, RemoteDocument>()
  /** Called before each push is applied, to simulate concurrent activity. */
  beforePush: ((request: PushRequest) => void | Promise<void>) | null = null
  pushCount = 0

  async listManifest(): Promise<RemoteEntry[]> {
    return [...this.rows.values()].map(({ id, revision, deleted }) => ({ id, revision, deleted }))
  }

  async fetchDocuments(ids: string[]): Promise<RemoteDocument[]> {
    return ids.flatMap((id) => {
      const row = this.rows.get(id)
      return row ? [{ ...row }] : []
    })
  }

  async push(request: PushRequest): Promise<PushResult> {
    await this.beforePush?.(request)
    this.pushCount += 1
    const row = this.rows.get(request.id)
    if (!row) {
      if (request.deleted) return { status: 'ok', revision: 0 }
      this.rows.set(request.id, {
        id: request.id,
        revision: 1,
        deleted: false,
        content: request.content,
        title: request.title,
        createdAt: request.createdAt,
        updatedAt: request.updatedAt,
      })
      return { status: 'ok', revision: 1 }
    }
    if (request.baseRevision === null || request.baseRevision !== row.revision) {
      return { status: 'conflict', revision: row.revision }
    }
    const revision = row.revision + 1
    this.rows.set(request.id, {
      ...row,
      revision,
      deleted: request.deleted,
      content: request.deleted ? '' : request.content,
      title: request.deleted ? '' : request.title,
      updatedAt: request.updatedAt,
    })
    return { status: 'ok', revision }
  }

  /** Writes a row as if another device had pushed it. */
  setRow(id: string, content: string, options: { deleted?: boolean } = {}): void {
    const row = this.rows.get(id)
    this.rows.set(id, {
      id,
      revision: (row?.revision ?? 0) + 1,
      deleted: options.deleted ?? false,
      content: options.deleted ? '' : content,
      title: '',
      createdAt: row?.createdAt ?? 1,
      updatedAt: Date.now(),
    })
  }
}
