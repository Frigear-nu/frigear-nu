// The outbox loop of the web side: claim the messages waiting for this phone (`POST /api/sms/device/outbox/claim`),
// hand each to `send`, report what became of it (`…/outbox/:id/result`), then wait and do it again. iOS runs it while
// the app is open (each message opens the compose sheet: assisted send); Android runs the same steps natively in its
// foreground service (`SmsGatewayService.kt`), so they keep going with the screen off. Pure: the unit tests drive it
// with fakes.

export interface OutboxItem {
  id: string
  to: string
  body: string
  /** The line's number (may be empty for a SIM that does not know it). */
  from: string
  numberId: string
  /** Android: the SIM to send from. */
  simSubscriptionId: number | null
}

export type SendOutcome
  = | { status: 'sent' }
    | { status: 'delivered' }
  /** Not sent: the server tries the next number (failover). */
    | { status: 'failed', error: string }

export interface OutboxLoopDeps {
  claim: (limit: number) => Promise<OutboxItem[]>
  send: (item: OutboxItem) => Promise<SendOutcome>
  report: (id: string, outcome: SendOutcome) => Promise<void>
  /** Resolves after `ms`, or early when `signal` aborts (a wake-up). */
  sleep?: (ms: number, signal: AbortSignal) => Promise<void>
  now?: () => number
}

export interface OutboxLoopOptions {
  /** Messages per claim. Default 10. */
  limit?: number
  /** Wait between claims while all is well, in ms. Default 20 s. */
  intervalMs?: number
  /** Longest wait after errors, in ms. Default 5 min. */
  maxBackoffMs?: number
}

export interface OutboxTick {
  at: number
  claimed: number
  sent: number
  failed: number
  /** The claim failed (offline, server down, token revoked): nothing was sent. */
  error?: unknown
  /** Reports that could not be delivered; the server re-queues stale claims (`sms:sweep`). */
  reportErrors: number
}

/**
 * How long to wait before the next claim: the interval while all is well, then doubling with each failed claim in a
 * row, up to `maxBackoffMs`. A full claim (as many messages as the limit) goes again at once: more are waiting.
 */
export function nextDelay(state: { errors: number, claimed: number, limit: number }, options: Required<OutboxLoopOptions>): number {
  if (state.errors > 0) return Math.min(options.intervalMs * 2 ** Math.min(state.errors, 16), options.maxBackoffMs)
  if (state.claimed >= state.limit) return 0
  return options.intervalMs
}

const defaultSleep = (ms: number, signal: AbortSignal) => new Promise<void>((resolve) => {
  if (signal.aborted) return resolve()
  const timer = setTimeout(resolve, ms)
  signal.addEventListener('abort', () => {
    clearTimeout(timer)
    resolve()
  }, { once: true })
})

export function createOutboxLoop(deps: OutboxLoopDeps, options: OutboxLoopOptions = {}) {
  const settings: Required<OutboxLoopOptions> = {
    limit: options.limit ?? 10,
    intervalMs: options.intervalMs ?? 20_000,
    maxBackoffMs: options.maxBackoffMs ?? 300_000,
  }
  const sleep = deps.sleep ?? defaultSleep
  const now = deps.now ?? Date.now
  const listeners = new Set<(tick: OutboxTick) => void>()

  let running = false
  // A stop() then start() while a round is still out must not leave two loops running.
  let generation = 0
  let inFlight: Promise<OutboxTick> | null = null
  let errors = 0
  let wakeController = new AbortController()

  /** One round: claim, send each in order, report each. Never throws. */
  async function runOnce(): Promise<OutboxTick> {
    if (inFlight) return inFlight
    inFlight = (async () => {
      const tick: OutboxTick = { at: now(), claimed: 0, sent: 0, failed: 0, reportErrors: 0 }
      let items: OutboxItem[]
      try {
        items = await deps.claim(settings.limit)
        errors = 0
      }
      catch (error) {
        errors++
        tick.error = error
        return tick
      }
      tick.claimed = items.length
      for (const item of items) {
        let outcome: SendOutcome
        try {
          outcome = await deps.send(item)
        }
        catch (error) {
          outcome = { status: 'failed', error: error instanceof Error ? error.message : String(error) }
        }
        if (outcome.status === 'failed') tick.failed++
        else tick.sent++
        try {
          await deps.report(item.id, outcome)
        }
        catch {
          tick.reportErrors++
        }
      }
      return tick
    })()
    try {
      const tick = await inFlight
      for (const listener of listeners) listener(tick)
      return tick
    }
    finally {
      inFlight = null
    }
  }

  async function loop(own: number) {
    const current = () => running && own === generation
    while (current()) {
      const tick = await runOnce()
      if (!current()) break
      const delay = nextDelay({ errors, claimed: tick.claimed, limit: settings.limit }, settings)
      if (delay > 0) await sleep(delay, wakeController.signal)
      if (wakeController.signal.aborted) wakeController = new AbortController()
    }
  }

  return {
    get running() {
      return running
    },
    /** Failed claims in a row. */
    get errors() {
      return errors
    },
    runOnce,
    start() {
      if (running) return
      running = true
      generation++
      wakeController = new AbortController()
      void loop(generation)
    },
    stop() {
      running = false
      wakeController.abort()
    },
    /** Claims now instead of after the wait (a push said messages are waiting, or the app came to the front). */
    wake() {
      errors = 0
      wakeController.abort()
    },
    onTick(listener: (tick: OutboxTick) => void) {
      listeners.add(listener)
      return () => listeners.delete(listener)
    },
  }
}

export type OutboxLoop = ReturnType<typeof createOutboxLoop>
