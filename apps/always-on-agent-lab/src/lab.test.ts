import { Database } from "bun:sqlite"
import { mkdtempSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { describe, expect, test } from "bun:test"
import { DIGEST_ID, DIGEST_PAYLOAD, WEBHOOK_ID, WEBHOOK_PAYLOAD, WEBHOOK_SOURCE, digestDedupeKey } from "./fixtures/scripted-session.ts"
import { acceptEvent, webhookResponse } from "./inbox/accept.ts"
import { createLab, type Lab } from "./lab.ts"

function tempLab(holdWakes = true): Lab {
  const dir = mkdtempSync(join(tmpdir(), "always-on-lab-"))
  return createLab({
    dbPath: join(dir, "lab.sqlite"),
    autoRecover: false,
    holdWakes,
  })
}

describe("inbox", () => {
  test("the same source id does not insert a second row or start a second run", async () => {
    const lab = tempLab(true)
    try {
      const first = acceptEvent(lab, {
        source: WEBHOOK_SOURCE,
        sourceEventId: WEBHOOK_ID,
        payload: WEBHOOK_PAYLOAD,
      })
      const duplicate = acceptEvent(lab, {
        source: WEBHOOK_SOURCE,
        sourceEventId: WEBHOOK_ID,
        payload: WEBHOOK_PAYLOAD,
      })
      expect(first.duplicate).toBe(false)
      expect(duplicate.duplicate).toBe(true)
      expect(lab.store.inboxCount()).toBe(1)
      expect(lab.worker.runs).toBe(0)

      lab.holdWakes = false
      await lab.worker.wake()
      expect(lab.worker.runs).toBe(1)

      const distinct = acceptEvent(lab, {
        source: WEBHOOK_SOURCE,
        sourceEventId: "mock-evt-deploy-2",
        payload: { ...WEBHOOK_PAYLOAD, text: "MOCK a different hook" },
      })
      expect(distinct.duplicate).toBe(false)
      await lab.worker.whenIdle()
      expect(lab.store.inboxCount()).toBe(2)
      expect(lab.worker.runs).toBe(2)
      expect(lab.store.inboxBySource(WEBHOOK_SOURCE, WEBHOOK_ID)?.status).toBe("done")
      expect(lab.store.inboxBySource(WEBHOOK_SOURCE, "mock-evt-deploy-2")?.status).toBe("done")
    } finally {
      lab.close()
    }
  })

  test("the webhook handler returns after the row is durable and before the run starts", async () => {
    const lab = tempLab(false)
    try {
      const response = webhookResponse(lab, {
        source: WEBHOOK_SOURCE,
        sourceEventId: WEBHOOK_ID,
        payload: WEBHOOK_PAYLOAD,
      })
      expect(response.status).toBe(202)
      expect(lab.worker.runs).toBe(0)
      expect(lab.store.hasBeat("ack")).toBe(true)
      expect(lab.store.hasBeat("wake")).toBe(false)

      const reader = new Database(lab.dbPath, { readonly: true })
      const row = reader
        .prepare("SELECT id, status FROM inbox WHERE source = ? AND source_event_id = ?")
        .get(WEBHOOK_SOURCE, WEBHOOK_ID) as { id: number; status: string } | null
      reader.close()
      expect(row?.status).toBe("pending")

      await lab.worker.whenIdle()
      expect(lab.worker.runs).toBe(1)
      expect(lab.store.hasBeat("wake")).toBe(true)
    } finally {
      lab.close()
    }
  })

  test("an HTTP webhook ack does not run the agent inside the request", async () => {
    const lab = tempLab(true)
    try {
      const response = await lab.fetch(
        new Request("http://lab.local/api/webhooks", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({
            source: WEBHOOK_SOURCE,
            sourceEventId: WEBHOOK_ID,
            payload: WEBHOOK_PAYLOAD,
          }),
        }),
      )
      expect(response.status).toBe(202)
      const body = (await response.json()) as { duplicate: boolean }
      expect(body.duplicate).toBe(false)
      expect(lab.worker.runs).toBe(0)
      expect(lab.store.inboxBySource(WEBHOOK_SOURCE, WEBHOOK_ID)?.status).toBe("pending")
    } finally {
      lab.close()
    }
  })
})

describe("crash recovery and outbox", () => {
  test("a killed worker leaves the event in flight and a successor finishes it once", async () => {
    const lab = tempLab(true)
    try {
      acceptEvent(lab, {
        source: WEBHOOK_SOURCE,
        sourceEventId: DIGEST_ID,
        payload: DIGEST_PAYLOAD,
      })
      lab.worker.armKillAfterOutbox()
      lab.holdWakes = false
      await lab.worker.wake()

      const inflight = lab.store.inboxBySource(WEBHOOK_SOURCE, DIGEST_ID)
      const key = digestDedupeKey(DIGEST_ID)
      const outbox = lab.store.outboxByKey(key)
      expect(inflight?.status).toBe("in_flight")
      expect(outbox?.delivery_count).toBe(1)
      expect(outbox?.status).toBe("delivered")
      expect(lab.dispatcher.sent).toHaveLength(1)
      expect(lab.store.hasBeat("crash")).toBe(true)
      expect(lab.worker.runs).toBe(1)

      await lab.worker.wake()
      expect(lab.store.inboxBySource(WEBHOOK_SOURCE, DIGEST_ID)?.status).toBe("done")
      expect(lab.store.outboxByKey(key)?.delivery_count).toBe(1)
      expect(lab.dispatcher.sent).toHaveLength(1)
      expect(lab.store.listDeliveries()).toHaveLength(1)
      expect(lab.store.hasBeat("retry-deduped")).toBe(true)
      expect(lab.worker.runs).toBe(2)
    } finally {
      lab.close()
    }
  })

  test("two enqueues with the same dedupe key produce one delivery", () => {
    const lab = tempLab(true)
    try {
      const key = "mock:outbox:direct"
      const first = lab.dispatcher.enqueue(key, "MOCK one summary", lab.now())
      const second = lab.dispatcher.enqueue(key, "MOCK one summary again", lab.now())
      expect(first.created).toBe(true)
      expect(second.created).toBe(false)
      expect(lab.dispatcher.flush("MOCK", lab.now())).toEqual({ delivered: 1, already: 0 })
      expect(lab.dispatcher.flush("MOCK", lab.now())).toEqual({ delivered: 0, already: 0 })
      expect(lab.store.outboxByKey(key)?.delivery_count).toBe(1)
      expect(lab.dispatcher.sent).toHaveLength(1)
      expect(lab.dispatcher.sent[0]?.transport).toBe("MOCK")
    } finally {
      lab.close()
    }
  })
})

describe("timers", () => {
  test("a due schedule advances and writes one inbox event", () => {
    const lab = tempLab(true)
    try {
      const now = lab.now()
      lab.store.insertTimer({
        category: "schedule",
        label: "MOCK daily digest",
        dueAt: now - 5,
        recurrenceMs: 60_000,
        payload: JSON.stringify({ mock: true, text: "MOCK daily digest" }),
        now,
      })
      expect(lab.scheduler.tick(now)).toBe(1)
      const timer = lab.store.listTimers()[0]
      expect(timer?.status).toBe("armed")
      expect(timer?.due_at).toBeGreaterThan(now)
      expect(lab.store.inboxCount()).toBe(1)
      expect(lab.store.hasBeat("timer-fired")).toBe(true)
      expect(lab.scheduler.tick(now)).toBe(0)
      expect(lab.store.inboxCount()).toBe(1)
      expect(lab.worker.runs).toBe(0)
    } finally {
      lab.close()
    }
  })
})
