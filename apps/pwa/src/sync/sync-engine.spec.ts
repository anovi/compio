import assert from 'node:assert'
import { DocumentRepository, MemoryDocumentStorage, type DocumentRecord } from '../documents'
import { FakeRemote } from './fake-remote'
import { MAX_CONTENT_BYTES, SyncEngine, type SyncEngineDeps } from './sync-engine'

const STARTER = 'Welcome to Compio'

/** One device: its own IndexedDB (in memory) and a sync engine for an account. */
class Device {
  readonly storage = new MemoryDocumentStorage()
  readonly repo: DocumentRepository
  private readonly remote: FakeRemote
  private readonly deps: Partial<SyncEngineDeps>
  private nextId = 1

  constructor(name: string, remote: FakeRemote, deps: Partial<SyncEngineDeps> = {}) {
    this.remote = remote
    this.deps = deps
    this.repo = new DocumentRepository({ storage: this.storage, createId: () => `${name}-${this.nextId++}` })
  }

  engine(overrides: Partial<SyncEngineDeps> = {}): SyncEngine {
    return new SyncEngine({
      store: this.repo,
      remote: this.remote,
      canPush: (doc) => doc.content !== STARTER,
      ...this.deps,
      ...overrides,
    })
  }

  /** Runs sync until nothing more is pending, like the scheduler does. */
  async sync(overrides: Partial<SyncEngineDeps> = {}) {
    let result = await this.engine(overrides).run()
    for (let i = 0; result.needsRerun && i < 5; i++) result = await this.engine(overrides).run()
    return result
  }

  async contents(): Promise<Record<string, string>> {
    const list = await this.repo.listDocumentsByUpdatedDesc()
    const entries = await Promise.all(list.map(async (doc) => [doc.id, (await this.repo.getDocument(doc.id))!.content]))
    return Object.fromEntries(entries)
  }

  async titles(): Promise<string[]> {
    return (await this.repo.listDocumentsByUpdatedDesc()).map((doc) => doc.title).sort()
  }

  raw(id: string): DocumentRecord | undefined {
    return this.storage.docs.get(id)
  }
}

function setup() {
  const remote = new FakeRemote()
  return { remote, a: new Device('a', remote), b: new Device('b', remote) }
}

describe('SyncEngine', () => {
  it('uploads existing local documents with their IDs on first sync, and they arrive on another device', async () => {
    const { remote, a, b } = setup()
    // Documents saved before sync existed have no sync fields at all.
    a.storage.docs.set('old-1', { id: 'old-1', content: 'rent = 1200', createdAt: 1, updatedAt: 2 })
    a.storage.docs.set('old-2', { id: 'old-2', content: 'pi * 2', createdAt: 1, updatedAt: 3 })
    await a.repo.bindToAccount('user-1')

    const result = await a.sync()

    assert.strictEqual(result.pushed, 2)
    assert.deepStrictEqual([...remote.rows.keys()].sort(), ['old-1', 'old-2'])
    assert.strictEqual(a.raw('old-1')?.dirty, false)
    assert.strictEqual(a.raw('old-1')?.syncedRevision, 1)

    await b.sync()
    assert.deepStrictEqual(await b.contents(), await a.contents())
  })

  it('does nothing on a second run when nothing changed', async () => {
    const { remote, a } = setup()
    await a.repo.saveDocument({ id: 'x', content: '1 + 1' })
    await a.sync()
    const pushes = remote.pushCount

    const result = await a.sync()
    assert.deepStrictEqual(result, { pulled: [], pushed: 0, conflicts: 0, needsRerun: false })
    assert.strictEqual(remote.pushCount, pushes)
  })

  it('takes edits made on another device', async () => {
    const { a, b } = setup()
    await a.repo.saveDocument({ id: 'x', content: 'v1' })
    await a.sync()
    await b.sync()

    await b.repo.saveDocument({ id: 'x', content: 'v2' })
    await b.sync()
    const result = await a.sync()

    assert.deepStrictEqual(result.pulled, ['x'])
    assert.strictEqual((await a.repo.getDocument('x'))?.content, 'v2')
  })

  it('keeps both versions on conflict: local keeps the ID, remote becomes a conflicted copy', async () => {
    const { a, b } = setup()
    await a.repo.saveDocument({ id: 'x', content: 'shared\nbase' })
    await a.sync()
    await b.sync()

    await a.repo.saveDocument({ id: 'x', content: 'shared\nfrom A' })
    await a.sync()
    await b.repo.saveDocument({ id: 'x', content: 'shared\nfrom B' })
    const result = await b.sync()

    assert.strictEqual(result.conflicts, 1)
    assert.strictEqual((await b.repo.getDocument('x'))?.content, 'shared\nfrom B')
    const titles = await b.titles()
    assert.strictEqual(titles.length, 2)
    assert.match(titles.find((t) => t.includes('conflicted copy'))!, /^shared \(conflicted copy \d{4}-\d\d-\d\d \d\d:\d\d\)$/)

    await a.sync()
    assert.deepStrictEqual(await a.contents(), await b.contents())
    assert.deepStrictEqual(Object.values(await a.contents()).sort(), ['shared\nfrom A', 'shared\nfrom B'])
  })

  it('makes no conflicted copy when both devices typed the same text', async () => {
    const { a, b } = setup()
    await a.repo.saveDocument({ id: 'x', content: 'v1' })
    await a.sync()
    await b.sync()

    await a.repo.saveDocument({ id: 'x', content: 'same' })
    await b.repo.saveDocument({ id: 'x', content: 'same' })
    await a.sync()
    const result = await b.sync()

    assert.strictEqual(result.conflicts, 0)
    assert.deepStrictEqual(Object.keys(await b.contents()), ['x'])
    assert.strictEqual(b.raw('x')?.dirty, false)
  })

  it('pushes deletions as tombstones, and other devices remove the document', async () => {
    const { remote, a, b } = setup()
    await a.repo.saveDocument({ id: 'x', content: 'v1' })
    await a.sync()
    await b.sync()

    await a.repo.deleteDocument('x')
    assert.strictEqual(a.raw('x')?.deletedAt != null, true, 'synced document is kept as a tombstone')
    await a.sync()
    assert.strictEqual(a.raw('x'), undefined, 'tombstone is dropped once pushed')
    assert.strictEqual(remote.rows.get('x')?.deleted, true)

    await b.sync()
    assert.deepStrictEqual(await b.contents(), {})
  })

  it('deletes never-synced documents right away', async () => {
    const { a } = setup()
    await a.repo.saveDocument({ id: 'x', content: 'v1' })
    await a.repo.deleteDocument('x')
    assert.strictEqual(a.raw('x'), undefined)
  })

  it('keeps an edit made on one device while another deleted the document (delete on A, edit on B)', async () => {
    const { a, b } = setup()
    await a.repo.saveDocument({ id: 'x', content: 'v1' })
    await a.sync()
    await b.sync()

    await a.repo.deleteDocument('x')
    await a.sync()
    await b.repo.saveDocument({ id: 'x', content: 'edited on B' })
    await b.sync()
    await a.sync()

    assert.strictEqual((await b.repo.getDocument('x'))?.content, 'edited on B')
    assert.strictEqual((await a.repo.getDocument('x'))?.content, 'edited on B')
  })

  it('keeps the edit when the other device deleted it without syncing yet (edit on A, delete on B)', async () => {
    const { a, b } = setup()
    await a.repo.saveDocument({ id: 'x', content: 'v1' })
    await a.sync()
    await b.sync()

    await a.repo.saveDocument({ id: 'x', content: 'edited on A' })
    await a.sync()
    await b.repo.deleteDocument('x')
    await b.sync()

    assert.strictEqual((await b.repo.getDocument('x'))?.content, 'edited on A')
    await a.sync()
    assert.strictEqual((await a.repo.getDocument('x'))?.content, 'edited on A')
  })

  it('keeps the record dirty when the user types during a push, and pushes the newer text next', async () => {
    const { remote, a } = setup()
    await a.repo.saveDocument({ id: 'x', content: 'v1' })
    remote.beforePush = async () => {
      remote.beforePush = null
      await a.repo.saveDocument({ id: 'x', content: 'v2' })
    }

    await a.engine().run()
    assert.strictEqual(remote.rows.get('x')?.content, 'v1')
    assert.strictEqual(a.raw('x')?.dirty, true)
    assert.strictEqual(a.raw('x')?.syncedRevision, 1)

    await a.sync()
    assert.strictEqual(remote.rows.get('x')?.content, 'v2')
    assert.strictEqual(a.raw('x')?.dirty, false)
  })

  it('never deletes from the server when space runs out', async () => {
    const { remote, a } = setup()
    await a.repo.bindToAccount('user-1')
    await a.repo.saveDocument({ id: 'old', content: 'old' })
    await a.sync()

    const evicted = await a.repo.deleteOldestDocument()
    assert.strictEqual(evicted?.id, 'old')
    await a.sync()

    assert.strictEqual(remote.rows.get('old')?.deleted, false)
    assert.strictEqual(a.raw('old'), undefined, 'not downloaded again')

    remote.setRow('old', 'changed elsewhere')
    await a.sync()
    assert.strictEqual((await a.repo.getDocument('old'))?.content, 'changed elsewhere')
  })

  it('evicts only documents that are safe on the server while signed in', async () => {
    const { a } = setup()
    await a.repo.bindToAccount('user-1')
    await a.repo.saveDocument({ id: 'unsynced', content: 'only copy' })
    assert.strictEqual(await a.repo.deleteOldestDocument(), null)
    assert.ok(a.raw('unsynced'))
  })

  it('does not upload the untouched starter document', async () => {
    const { remote, a } = setup()
    await a.repo.saveDocument({ id: 'welcome', content: STARTER })
    await a.sync()
    assert.strictEqual(remote.rows.size, 0)

    await a.repo.saveDocument({ id: 'welcome', content: `${STARTER}\nmy notes` })
    await a.sync()
    assert.strictEqual(remote.rows.size, 1)
  })

  it('keeps documents over the server limit on the device', async () => {
    const { remote, a } = setup()
    await a.repo.saveDocument({ id: 'huge', content: 'x'.repeat(MAX_CONTENT_BYTES + 1) })
    await a.sync()
    assert.strictEqual(remote.rows.size, 0)
    assert.strictEqual(a.raw('huge')?.dirty, true)
  })

  it('merges documents of two devices that both had local documents', async () => {
    const { a, b } = setup()
    await a.repo.saveDocument({ id: 'a-doc', content: 'from A' })
    await b.repo.saveDocument({ id: 'b-doc', content: 'from B' })
    await a.sync()
    await b.sync()
    await a.sync()

    assert.deepStrictEqual(await a.contents(), { 'a-doc': 'from A', 'b-doc': 'from B' })
    assert.deepStrictEqual(await b.contents(), await a.contents())
  })

  it('resolves the same ID created on two devices before either synced', async () => {
    const { a, b } = setup()
    await a.repo.saveDocument({ id: 'link', content: 'A text' })
    await b.repo.saveDocument({ id: 'link', content: 'B text' })
    await a.sync()
    const result = await b.sync()

    assert.strictEqual(result.conflicts, 1)
    assert.strictEqual((await b.repo.getDocument('link'))?.content, 'B text')
    await a.sync()
    assert.deepStrictEqual(Object.values(await a.contents()).sort(), ['A text', 'B text'])
  })

  it('pushes all edits made offline in one run after reconnecting', async () => {
    const { remote, a } = setup()
    for (const id of ['1', '2', '3']) await a.repo.saveDocument({ id, content: `doc ${id}` })
    await a.sync()
    for (const id of ['1', '2', '3']) await a.repo.saveDocument({ id, content: `doc ${id} edited offline` })

    const result = await a.sync()
    assert.strictEqual(result.pushed, 3)
    assert.deepStrictEqual([...remote.rows.values()].map((row) => row.content).sort(), [
      'doc 1 edited offline',
      'doc 2 edited offline',
      'doc 3 edited offline',
    ])
  })

  it('re-uploads a document whose server row was purged', async () => {
    const { remote, a } = setup()
    await a.repo.saveDocument({ id: 'x', content: 'v1' })
    await a.sync()
    remote.rows.delete('x')

    await a.sync()
    assert.strictEqual(remote.rows.get('x')?.content, 'v1')
  })

  it('asks before replacing a local document, and leaves it alone when refused', async () => {
    const { a, b } = setup()
    await a.repo.saveDocument({ id: 'open', content: 'v1' })
    await a.sync()
    await b.sync()
    await b.repo.saveDocument({ id: 'open', content: 'v2' })
    await b.sync()

    const seen: string[] = []
    const result = await a.sync({
      beforeApplyRemote: (id, local, remote) => {
        seen.push(`${id}: ${local?.content} -> ${remote.content}`)
        return false
      },
    })
    assert.deepStrictEqual(seen, ['open: v1 -> v2'])
    assert.deepStrictEqual(result.pulled, [])
    assert.strictEqual((await a.repo.getDocument('open'))?.content, 'v1')

    await a.sync()
    assert.strictEqual((await a.repo.getDocument('open'))?.content, 'v2')
  })

  describe('accounts on one device', () => {
    it('never uploads documents of a previous account to the next one', async () => {
      const remoteA = new FakeRemote()
      const remoteB = new FakeRemote()
      const device = new Device('d', remoteA)
      await device.repo.bindToAccount('user-a')
      await device.repo.saveDocument({ id: 'a-private', content: 'A only' })
      await device.sync()

      // A's session ends without signing out; B signs in on the same device.
      await device.repo.bindToAccount('user-b')
      await new Device('d', remoteB).engine({ store: device.repo }).run()

      assert.strictEqual(remoteB.rows.size, 0)
      assert.strictEqual(device.raw('a-private'), undefined)
    })

    it('keeps documents on sign-out as device documents, or removes them', async () => {
      const { remote, a } = setup()
      await a.repo.bindToAccount('user-1')
      await a.repo.saveDocument({ id: 'x', content: 'v1' })
      await a.sync()

      await a.repo.releaseAccount({ keep: true })
      assert.strictEqual(await a.repo.getSyncUserId(), null)
      assert.strictEqual(a.raw('x')?.syncedRevision, null)
      assert.strictEqual(a.raw('x')?.dirty, true)

      // Signing in again with the same account doesn't duplicate anything.
      await a.repo.bindToAccount('user-1')
      await a.sync()
      assert.deepStrictEqual(Object.keys(await a.contents()), ['x'])
      assert.strictEqual(remote.rows.size, 1)

      await a.repo.releaseAccount({ keep: false })
      assert.deepStrictEqual(await a.contents(), {})
      assert.strictEqual(remote.rows.get('x')?.deleted, false, 'removing from the device keeps the server copy')
    })
  })
})
