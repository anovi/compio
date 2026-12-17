import type { RemoteDocumentData } from '../documents'

/** One row of the server's document list. */
export type RemoteEntry = {
  id: string
  revision: number
  deleted: boolean
}

export type RemoteDocument = RemoteDocumentData

export type PushRequest = {
  id: string
  /** Server revision the change is based on; null = "I believe this is new". */
  baseRevision: number | null
  content: string
  title: string
  createdAt: number
  updatedAt: number
  deleted: boolean
}

export type PushResult =
  | { status: 'ok'; revision: number }
  | { status: 'conflict'; revision: number | null }

/**
 * The server side of sync, for the signed-in user only. Implemented by
 * SupabaseRemote, and by FakeRemote in tests.
 */
export interface SyncRemote {
  listManifest(): Promise<RemoteEntry[]>
  fetchDocuments(ids: string[]): Promise<RemoteDocument[]>
  /** Compare-and-set on the revision (push_document in supabase/migrations). */
  push(request: PushRequest): Promise<PushResult>
}
