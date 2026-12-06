import { runLive } from "../agent/live.ts"
import { runMock } from "../agent/mock.ts"
import type { AgentEffects, AgentEvent, AgentResult } from "../agent/types.ts"
import type { Lab } from "../lab.ts"
import { transcriptTooLong } from "../memory/files.ts"
import type { EventPayload, InboxRow } from "../store/types.ts"

const LEASE_TTL_MS = 5_000

export class InboxWorker {
  id = crypto.randomUUID()
  runs = 0
  killAfterOutbox = false
  autoRecover: boolean
  recoverDelayMs: number
  private tail: Promise<void> = Promise.resolve()
  private pumping = false
  private inRun = false
  private lab: Lab

  constructor(lab: Lab) {
    this.lab = lab
    this.autoRecover = lab.autoRecover
    this.recoverDelayMs = lab.recoverDelayMs
  }

  /** Queue a wake. The run starts on a microtask, never inside the caller. */
  schedule(): void {
    if (this.lab.holdWakes) return
    this.tail = this.tail.then(() => this.pump())
  }

  whenIdle(): Promise<void> {
    return this.tail
  }

  async wake(): Promise<void> {
    this.schedule()
    await this.whenIdle()
  }

  armKillAfterOutbox(): void {
    this.killAfterOutbox = true
    this.lab.beat(
      "kill-armed",
      "Kill worker armed — crash after the outbox insert, before inbox done",
      "MOCK the in-flight lease will be released",
    )
  }

  kill(): void {
    if (this.inRun) {
      this.armKillAfterOutbox()
      return
    }
    const now = this.lab.now()
    this.lab.store.crashLease(now)
    this.lab.beat("crash", "Kill worker while asleep — lease released", "No run was in flight")
    this.id = crypto.randomUUID()
    this.lab.broadcast()
  }

  private async pump(): Promise<void> {
    if (this.pumping) return
    this.pumping = true
    try {
      while (!this.lab.holdWakes) {
        const outcome = await this.runOnce()
        if (outcome === "crashed" || outcome === "blocked" || outcome === "idle") break
      }
    } finally {
      this.pumping = false
    }
  }

  private async runOnce(): Promise<"ran" | "idle" | "crashed" | "blocked"> {
    const now = this.lab.now()
    if (!this.lab.store.acquireLease(this.id, now, LEASE_TTL_MS)) {
      this.lab.beat("sleep", "Lease held by the active worker", "A second worker did not start a run")
      return "idle"
    }
    const claimed = this.lab.store.claimBatch(this.id, this.lab.now())
    if (claimed.rows.length === 0) {
      this.lab.store.releaseAsleep(this.id, this.lab.now())
      return "idle"
    }

    this.inRun = true
    this.runs += 1
    const events = claimed.rows.map((row) => toAgentEvent(row, claimed.reclaimed))
    this.lab.beat(
      "wake",
      claimed.reclaimed ? "New worker woke and reclaimed the in-flight event" : "Worker woke",
      claimed.reclaimed ? "Inbox is the source of truth after the crash" : "Pulled pending events before doing work",
    )
    this.lab.beat(
      "batch",
      `Batched ${events.length} inbox event${events.length === 1 ? "" : "s"} into one run`,
      events
        .map((event) => `${event.payload.kind} ${event.source}/${event.sourceEventId}`)
        .join(" · "),
    )
    this.lab.broadcast()

    let result: AgentResult
    try {
      result = await this.execute(events)
    } catch (error) {
      const message = error instanceof Error ? error.message : "Run failed"
      this.lab.beat("error", "Run failed", message)
      this.lab.store.releaseToPending(
        claimed.rows.map((row) => row.id),
        this.lab.now(),
      )
      this.lab.store.releaseAsleep(this.id, this.lab.now())
      this.inRun = false
      this.lab.broadcast()
      return "blocked"
    }

    const transport = this.lab.mode === "mock" ? "MOCK" : "LIVE"
    if (result.blocked) {
      this.inRun = false
      return "blocked"
    }

    const flush = this.lab.dispatcher.flush(transport, this.lab.now())
    if (result.decision === "send" && result.outboxKey) {
      const row = this.lab.store.outboxByKey(result.outboxKey)
      if (row && !result.outboxCreated && row.delivery_count === 1) {
        this.lab.beat(
          "retry-deduped",
          "Retried run hit the same dedupe key — delivery count stays 1",
          `${transport} ${row.dedupe_key} · ${transport} transport log has ${this.lab.dispatcher.sent.filter((item) => item.dedupeKey === row.dedupe_key).length} send`,
        )
      } else if (flush.delivered > 0) {
        this.lab.beat(
          "delivered",
          "Dispatcher delivered once",
          `${transport} ${result.outboxKey} · delivery count ${row?.delivery_count ?? 0}`,
        )
      }
    }

    if (this.killAfterOutbox) {
      this.killAfterOutbox = false
      this.lab.store.crashLease(this.lab.now())
      this.lab.beat(
        "crash",
        "Kill worker: crashed after the outbox insert, before the inbox event was marked done",
        "The in-flight row stays in the inbox for the next worker",
      )
      this.id = crypto.randomUUID()
      this.inRun = false
      if (this.autoRecover) {
        const delay = this.recoverDelayMs
        setTimeout(() => {
          this.lab.store.setLeaseState("restarting", this.lab.now())
          this.lab.beat("restarting", "Successor worker is restarting", "It will claim the same inbox event")
          this.schedule()
        }, delay)
      }
      return "crashed"
    }

    if (result.decision !== "deferred") {
      this.lab.store.markDone(
        claimed.rows.map((row) => row.id),
        this.lab.now(),
      )
    } else {
      this.lab.store.markDone(
        claimed.rows.map((row) => row.id),
        this.lab.now(),
      )
    }
    this.lab.store.releaseAsleep(this.id, this.lab.now())
    this.lab.beat("sleep", "Asleep until the next inbox event", result.decision)
    this.inRun = false
    this.lab.broadcast()
    return "ran"
  }

  private async execute(events: AgentEvent[]): Promise<AgentResult> {
    if (this.lab.mode === "live" && !this.lab.llm.ready) {
      this.lab.beat(
        "live-help",
        "Live mode needs LLM_API_KEY and LLM_MODEL",
        "Nothing was sent. The key never reaches the browser. Switch back to Mock or fill .env.example and restart.",
      )
      this.lab.store.releaseToPending(
        events.map((event) => event.id),
        this.lab.now(),
      )
      this.lab.store.releaseAsleep(this.id, this.lab.now())
      this.lab.broadcast()
      return { decision: "send_nothing", sessionId: "", blocked: true }
    }
    const fx = this.effects()
    if (this.lab.mode === "mock") return runMock(events, fx)
    return runLive(events, fx, {
      apiKey: this.lab.llm.key,
      model: this.lab.llm.model,
      baseUrl: this.lab.llm.baseUrl,
    })
  }

  private effects(): AgentEffects {
    const lab = this.lab
    return {
      now: () => lab.now(),
      mode: lab.mode,
      readMemory: (path) => lab.store.readMemory(path) ?? "",
      writeMemory: (path, content) => lab.store.writeMemory(path, content, lab.now()),
      armTimer: (input) => {
        const tag = lab.mode === "mock" ? "MOCK" : "LIVE"
        const label = input.label.includes(tag) ? input.label : `${tag} ${input.label}`
        lab.store.insertTimer({
          category: input.category,
          label,
          dueAt: lab.now() + input.dueInMs,
          recurrenceMs: input.category === "schedule" ? (input.recurrenceMs ?? 60_000) : null,
          payload: JSON.stringify({
            kind: "timer",
            mock: lab.mode === "mock",
            text: input.text.includes(tag) ? input.text : `${tag} ${input.text}`,
            label,
          }),
          now: lab.now(),
        })
      },
      enqueueOutbox: (dedupeKey, body) => lab.dispatcher.enqueue(dedupeKey, body, lab.now()),
      openSession: () => {
        const prefix = lab.mode === "mock" ? "mock-session-" : "live-session-"
        const id = lab.store.nextSessionId(prefix)
        lab.store.insertSession({ id, transcript: "[]", status: "open", now: lab.now() })
        return id
      },
      resumeSession: (sessionId) => {
        const session = lab.store.session(sessionId)
        if (!session) return false
        const transcript = parseTranscript(session.transcript)
        if (transcriptTooLong(transcript)) {
          lab.beat(
            "session",
            "Session hit the hard cap — started fresh",
            "Anything that must persist is already in memory files",
          )
          return false
        }
        lab.store.updateSession(sessionId, { status: "open", deferredTool: null, deferredArgs: null }, lab.now())
        return true
      },
      defer: (sessionId, tool, args) => {
        const session = lab.store.session(sessionId)
        const transcript = parseTranscript(session?.transcript ?? "[]")
        transcript.push({ role: "assistant", tool, deferred: true, args })
        lab.store.updateSession(
          sessionId,
          { status: "waiting", transcript: JSON.stringify(transcript), deferredTool: tool, deferredArgs: args },
          lab.now(),
        )
      },
      closeSession: (sessionId) => {
        lab.store.updateSession(sessionId, { status: "closed" }, lab.now())
      },
      beat: (beat, label, detail) => lab.beat(beat, label, detail),
    }
  }
}

function toAgentEvent(row: InboxRow, reclaimed: boolean): AgentEvent {
  let payload: EventPayload = { kind: "webhook", text: row.payload }
  try {
    payload = JSON.parse(row.payload) as EventPayload
  } catch {
    payload = { kind: "webhook", text: row.payload }
  }
  return {
    id: row.id,
    source: row.source,
    sourceEventId: row.source_event_id,
    payload,
    resumeSessionId: row.resume_session_id,
    reclaimed,
  }
}

function parseTranscript(raw: string): unknown[] {
  try {
    const value = JSON.parse(raw) as unknown
    return Array.isArray(value) ? value : []
  } catch {
    return []
  }
}
