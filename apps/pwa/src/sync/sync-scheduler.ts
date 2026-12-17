import type { SyncRunResult } from './sync-engine'

export type SyncStatus =
  | { state: 'idle'; lastSyncAt: number | null }
  | { state: 'syncing'; lastSyncAt: number | null; progress: { done: number; total: number } | null }
  | { state: 'offline'; lastSyncAt: number | null }
  | { state: 'error'; lastSyncAt: number | null; message: string }

export type SyncSchedulerDeps = {
  run: () => Promise<SyncRunResult>
  onResult?: (result: SyncRunResult) => void
  isOnline?: () => boolean
  now?: () => number
}

/** Delay after a local edit (proposal §7.1). */
export const EDIT_DELAY_MS = 2000
/** Retries after failures: 5 s, 15 s, 1 min, then every 5 min. */
const RETRY_DELAYS_MS = [5_000, 15_000, 60_000, 300_000]
/** A run that keeps hitting conflicts is retried at most this many times in a row. */
const MAX_IMMEDIATE_RERUNS = 3

/**
 * Runs sync one at a time. A request during a run schedules one more run
 * after it. Failures are retried with backoff; the next request resets it.
 */
export class SyncScheduler {
  private readonly runSync: () => Promise<SyncRunResult>
  private readonly onResult: (result: SyncRunResult) => void
  private readonly isOnline: () => boolean
  private readonly now: () => number

  private status: SyncStatus = { state: 'idle', lastSyncAt: null }
  private readonly listeners = new Set<(status: SyncStatus) => void>()
  private timer: ReturnType<typeof setTimeout> | null = null
  private timerDue = Infinity
  private running: Promise<void> | null = null
  private pending = false
  private failures = 0
  private reruns = 0
  private stopped = false

  constructor(deps: SyncSchedulerDeps) {
    this.runSync = deps.run
    this.onResult = deps.onResult ?? (() => {})
    this.isOnline = deps.isOnline ?? (() => navigator.onLine)
    this.now = deps.now ?? Date.now
  }

  get current(): SyncStatus {
    return this.status
  }

  subscribe(listener: (status: SyncStatus) => void): () => void {
    this.listeners.add(listener)
    listener(this.status)
    return () => this.listeners.delete(listener)
  }

  /** Asks for a run in `delayMs` (or sooner, if one is already due sooner). */
  request(delayMs = 0): void {
    if (this.stopped) return
    this.failures = 0
    this.schedule(delayMs)
  }

  /** Reports progress of the current run. */
  progress(done: number, total: number): void {
    if (this.status.state === 'syncing') this.setStatus({ ...this.status, progress: { done, total } })
  }

  /** Stops scheduling and waits for a run in progress to finish. */
  async stop(): Promise<void> {
    this.stopped = true
    this.clearTimer()
    await this.running
  }

  /** Runs now and waits for it (e.g. before signing out). Resolves to success. */
  async flush(): Promise<boolean> {
    await this.running
    this.clearTimer()
    await this.launch()
    return this.status.state === 'idle'
  }

  private schedule(delayMs: number): void {
    const due = this.now() + delayMs
    if (this.timer !== null && this.timerDue <= due) return
    this.clearTimer()
    this.timerDue = due
    this.timer = setTimeout(() => {
      this.timer = null
      this.timerDue = Infinity
      this.start()
    }, delayMs)
  }

  private clearTimer(): void {
    if (this.timer !== null) clearTimeout(this.timer)
    this.timer = null
    this.timerDue = Infinity
  }

  private start(): void {
    if (this.stopped) return
    if (this.running) {
      this.pending = true
      return
    }
    void this.launch()
  }

  private launch(): Promise<void> {
    const running = this.execute().finally(() => {
      this.running = null
      if (this.pending && !this.stopped) {
        this.pending = false
        this.schedule(0)
      }
    })
    this.running = running
    return running
  }

  private async execute(): Promise<void> {
    const lastSyncAt = this.status.lastSyncAt
    if (!this.isOnline()) {
      this.setStatus({ state: 'offline', lastSyncAt })
      return
    }
    this.setStatus({ state: 'syncing', lastSyncAt, progress: null })
    try {
      const result = await this.runSync()
      this.failures = 0
      this.setStatus({ state: 'idle', lastSyncAt: this.now() })
      this.onResult(result)
      if (result.needsRerun && this.reruns < MAX_IMMEDIATE_RERUNS) {
        this.reruns += 1
        this.pending = true
      } else {
        this.reruns = 0
      }
    } catch (error) {
      console.warn('Sync failed:', error)
      const offline = !this.isOnline()
      this.setStatus(
        offline ? { state: 'offline', lastSyncAt } : { state: 'error', lastSyncAt, message: errorMessage(error) },
      )
      if (!offline && !this.stopped) {
        this.schedule(RETRY_DELAYS_MS[Math.min(this.failures, RETRY_DELAYS_MS.length - 1)])
        this.failures += 1
      }
    }
  }

  private setStatus(status: SyncStatus): void {
    this.status = status
    for (const listener of this.listeners) listener(status)
  }
}

function errorMessage(error: unknown): string {
  if (error && typeof error === 'object' && 'message' in error && typeof error.message === 'string') {
    return error.message
  }
  return 'Sync failed'
}
