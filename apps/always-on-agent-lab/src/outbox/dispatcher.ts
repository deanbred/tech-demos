import type { LabStore } from "../store/db.ts"
import type { OutboxRow } from "../store/types.ts"

export type TransportRecord = {
  dedupeKey: string
  body: string
  transport: string
}

/**
 * Formal outbox. The in-memory `sent` log is the mock (or live) transport.
 * The sqlite delivery row is what makes a retry a no-op, even after the
 * in-memory log would have been lost.
 */
export class Dispatcher {
  readonly sent: TransportRecord[] = []
  private store: LabStore

  constructor(store: LabStore) {
    this.store = store
  }

  enqueue(dedupeKey: string, body: string, now: number): { created: boolean; row: OutboxRow } {
    return this.store.enqueueOutbox(dedupeKey, body, now)
  }

  flush(transport: string, now: number): { delivered: number; already: number } {
    const pending = this.store.pendingOutbox()
    let delivered = 0
    let already = 0
    for (const row of pending) {
      const prior = this.store.priorDelivery(row.dedupe_key)
      if (prior) {
        this.store.markOutboxDelivered(row.dedupe_key, now)
        already += 1
        continue
      }
      this.store.recordDelivery(row.dedupe_key, row.body, transport, now)
      this.sent.push({ dedupeKey: row.dedupe_key, body: row.body, transport })
      delivered += 1
    }
    return { delivered, already }
  }

  clearTransport(): void {
    this.sent.splice(0, this.sent.length)
  }
}
