import type { DocumentRecord, DocumentStorage } from './storage'

/** In-memory DocumentStorage for tests. */
export class MemoryDocumentStorage implements DocumentStorage {
  readonly docs = new Map<string, DocumentRecord>()
  readonly meta = new Map<string, string>()

  async getDocument(id: string): Promise<DocumentRecord | null> {
    const doc = this.docs.get(id)
    return doc ? { ...doc } : null
  }

  async putDocument(document: DocumentRecord): Promise<void> {
    this.docs.set(document.id, { ...document })
  }

  async listDocuments(): Promise<DocumentRecord[]> {
    return [...this.docs.values()].map((doc) => ({ ...doc }))
  }

  async deleteDocument(id: string): Promise<void> {
    this.docs.delete(id)
  }

  async updateDocument(
    id: string,
    updater: (current: DocumentRecord | null) => DocumentRecord | null | undefined,
  ): Promise<DocumentRecord | null> {
    const current = this.docs.get(id)
    const next = updater(current ? { ...current } : null)
    if (next === undefined) return current ? { ...current } : null
    if (next === null) this.docs.delete(id)
    else this.docs.set(id, { ...next })
    return next
  }

  async getMeta(key: string): Promise<string | null> {
    return this.meta.get(key) ?? null
  }

  async setMeta(key: string, value: string): Promise<void> {
    this.meta.set(key, value)
  }
}
