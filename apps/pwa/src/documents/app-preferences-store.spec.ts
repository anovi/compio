import assert from 'node:assert'
import { AppPreferencesStore } from './app-preferences-store'
import { MemoryDocumentStorage } from './memory-storage'

class FakeStorage extends MemoryDocumentStorage {}

describe('AppPreferencesStore', () => {
  it('stores and reads hasVisited flag', async () => {
    const store = new AppPreferencesStore({ storage: new FakeStorage() })

    assert.strictEqual(await store.getHasVisited(), false)
    await store.setHasVisited(true)
    assert.strictEqual(await store.getHasVisited(), true)
    await store.setHasVisited(false)
    assert.strictEqual(await store.getHasVisited(), false)
  })

  it('stores and reads colorScheme', async () => {
    const store = new AppPreferencesStore({ storage: new FakeStorage() })

    assert.strictEqual(await store.getColorScheme(), null)
    await store.setColorScheme('light')
    assert.strictEqual(await store.getColorScheme(), 'light')
    await store.setColorScheme('dark')
    assert.strictEqual(await store.getColorScheme(), 'dark')
  })

  it('stores and reads palette', async () => {
    const store = new AppPreferencesStore({ storage: new FakeStorage() })

    assert.strictEqual(await store.getPalette(), null)
    await store.setPalette('blue')
    assert.strictEqual(await store.getPalette(), 'blue')
  })

  it('ignores unknown palettes', async () => {
    const storage = new FakeStorage()
    await storage.setMeta('palette', 'neon')
    const store = new AppPreferencesStore({ storage })

    assert.strictEqual(await store.getPalette(), null)
  })
})
