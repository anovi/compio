import type { SupabaseClient } from '@supabase/supabase-js'
import type { PushRequest, PushResult, RemoteDocument, RemoteEntry, SyncRemote } from './sync-remote'

/** PostgREST's default maximum rows per request. */
const PAGE_SIZE = 1000

type DocumentRow = {
  id: string
  revision: number
  deleted_at: string | null
  content: string
  title: string
  created_at: string
  updated_at: string
}

/**
 * `public.documents` and `push_document` (supabase/migrations), as the
 * signed-in user. Row Level Security limits every query to their own rows.
 */
export class SupabaseRemote implements SyncRemote {
  private readonly client: SupabaseClient

  constructor(client: SupabaseClient) {
    this.client = client
  }

  async listManifest(): Promise<RemoteEntry[]> {
    const entries: RemoteEntry[] = []
    for (let from = 0; ; from += PAGE_SIZE) {
      const { data, error } = await this.client
        .from('documents')
        .select('id, revision, deleted_at')
        .order('id')
        .range(from, from + PAGE_SIZE - 1)
      if (error) throw error
      const rows = data as Pick<DocumentRow, 'id' | 'revision' | 'deleted_at'>[]
      for (const row of rows) {
        entries.push({ id: row.id, revision: Number(row.revision), deleted: row.deleted_at !== null })
      }
      if (rows.length < PAGE_SIZE) return entries
    }
  }

  async fetchDocuments(ids: string[]): Promise<RemoteDocument[]> {
    if (ids.length === 0) return []
    const { data, error } = await this.client
      .from('documents')
      .select('id, revision, deleted_at, content, title, created_at, updated_at')
      .in('id', ids)
    if (error) throw error
    return (data as DocumentRow[]).map((row) => ({
      id: row.id,
      revision: Number(row.revision),
      deleted: row.deleted_at !== null,
      content: row.content,
      title: row.title,
      createdAt: Date.parse(row.created_at),
      updatedAt: Date.parse(row.updated_at),
    }))
  }

  async push(request: PushRequest): Promise<PushResult> {
    const { data, error } = await this.client.rpc('push_document', {
      p_id: request.id,
      p_base_revision: request.baseRevision,
      p_content: request.content,
      p_title: request.title,
      p_created_at: new Date(request.createdAt).toISOString(),
      p_updated_at: new Date(request.updatedAt).toISOString(),
      p_deleted: request.deleted,
    })
    if (error) throw error
    const result = data as { status: string; revision: number | null }
    if (result.status === 'ok') return { status: 'ok', revision: Number(result.revision) }
    if (result.status === 'conflict') {
      return { status: 'conflict', revision: result.revision === null ? null : Number(result.revision) }
    }
    throw new Error(`push_document returned ${JSON.stringify(data)}`)
  }
}
