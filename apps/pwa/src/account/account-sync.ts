import { canApplyRemote, type AppContext } from '../app'
import { isDirty } from '../documents'
import { EDIT_DELAY_MS, SupabaseRemote, SyncEngine, SyncScheduler, type SyncRunResult, type SyncStatus } from '../sync'
import type { AuthService, AuthState } from './auth-service'

/** Sync every minute while the app is visible (proposal §7.1). */
const POLL_INTERVAL_MS = 60_000

type Ctx = Pick<AppContext, 'repository' | 'session' | 'starterContent' | 'documents' | 'ui'>

/**
 * Connects document sync to the signed-in account: starts it on sign-in,
 * triggers runs after edits, on focus, when back online and every minute,
 * and handles signing out.
 */
export class AccountSync {
  private scheduler: SyncScheduler | null = null
  private userId: string | null = null
  private statusUnsubscribe: (() => void) | null = null
  private readonly listeners = new Set<(status: SyncStatus | null) => void>()
  /** Auth changes are handled one at a time, in order. */
  private queue: Promise<void> = Promise.resolve()

  private readonly auth: AuthService
  private readonly ctx: Ctx

  constructor(auth: AuthService, ctx: Ctx) {
    this.auth = auth
    this.ctx = ctx
    auth.subscribe((state) => {
      this.queue = this.queue.then(() => this.onAuthState(state)).catch((error) => {
        console.warn('Could not start sync:', error)
      })
    })
    ctx.repository.onLocalChange(() => this.scheduler?.request(EDIT_DELAY_MS))
    window.addEventListener('online', () => this.scheduler?.request())
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible') this.scheduler?.request()
    })
    setInterval(() => {
      if (document.visibilityState === 'visible') this.scheduler?.request()
    }, POLL_INTERVAL_MS)
  }

  /** Null while not syncing (signed out). */
  get status(): SyncStatus | null {
    return this.scheduler?.current ?? null
  }

  subscribe(listener: (status: SyncStatus | null) => void): () => void {
    this.listeners.add(listener)
    listener(this.status)
    return () => this.listeners.delete(listener)
  }

  syncNow(): void {
    this.scheduler?.request()
  }

  /**
   * Before signing out: pushes what it can, then counts the documents whose
   * changes would only exist on this device (the untouched starter document
   * doesn't count).
   */
  async prepareSignOut(): Promise<{ unsynced: number }> {
    await this.ctx.ui.persistence?.flush()
    await this.scheduler?.flush()
    const docs = await this.ctx.repository.listForSync()
    return { unsynced: docs.filter((doc) => isDirty(doc) && doc.content !== this.ctx.starterContent).length }
  }

  /** Signs out; `keep` leaves the documents on the device, unsynced. */
  async signOut(options: { keep: boolean }): Promise<void> {
    await this.ctx.ui.persistence?.flush()
    await this.stop()
    await this.auth.signOut()
    await this.ctx.repository.releaseAccount(options)
    if (!options.keep) await this.ctx.documents.openLatestOrNew()
    this.ctx.ui.drawer?.refresh()
  }

  private async onAuthState(state: AuthState): Promise<void> {
    if (state.status === 'signed-in') {
      if (state.user.id !== this.userId) await this.start(state.user.id)
    } else if (state.status === 'signed-out' && this.userId !== null) {
      // The session ended without signing out here (expired, or signed out in
      // another tab). Documents stay bound to the account for when it returns.
      await this.stop()
    }
  }

  private async start(userId: string): Promise<void> {
    await this.stop()
    this.userId = userId
    await this.ctx.ui.persistence?.flush()
    await this.ctx.repository.bindToAccount(userId)
    const remote = new SupabaseRemote(await this.auth.getClient())

    const scheduler: SyncScheduler = new SyncScheduler({
      run: () =>
        withSyncLock(async () => {
          await this.ctx.ui.persistence?.flush()
          return engine.run()
        }),
      onResult: (result) => this.afterRun(result),
    })
    const engine = new SyncEngine({
      store: this.ctx.repository,
      remote,
      canPush: (doc) => doc.content !== this.ctx.starterContent,
      beforeApplyRemote: (id, local, remoteDoc) => canApplyRemote(this.ctx, id, local, remoteDoc),
      onProgress: (done, total) => scheduler.progress(done, total),
    })

    this.scheduler = scheduler
    this.statusUnsubscribe = scheduler.subscribe(() => this.emit())
    scheduler.request()
  }

  private async stop(): Promise<void> {
    const scheduler = this.scheduler
    this.scheduler = null
    this.userId = null
    this.statusUnsubscribe?.()
    this.statusUnsubscribe = null
    await scheduler?.stop()
    this.emit()
  }

  private afterRun(result: SyncRunResult): void {
    if (result.pulled.length > 0 || result.pushed > 0 || result.conflicts > 0) {
      this.ctx.ui.drawer?.refresh()
    }
  }

  private emit(): void {
    for (const listener of this.listeners) listener(this.status)
  }
}

/** One sync at a time across tabs of the app, where the browser supports it. */
function withSyncLock<T>(run: () => Promise<T>): Promise<T> {
  if (!('locks' in navigator)) return run()
  return navigator.locks.request('compio-sync', run)
}
