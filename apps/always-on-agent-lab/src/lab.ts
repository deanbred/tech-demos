import { mkdirSync } from "node:fs"
import path from "node:path"
import { readLlmEnv } from "./agent/live.ts"
import {
  DIGEST_ID,
  DIGEST_PAYLOAD,
  FOLLOW_UP_LABEL,
  USER_MESSAGES,
  WEBHOOK_ID,
  WEBHOOK_PAYLOAD,
  WEBHOOK_SOURCE,
} from "./fixtures/scripted-session.ts"
import { acceptEvent, webhookResponse, type IncomingEvent } from "./inbox/accept.ts"
import { seedMemory } from "./memory/files.ts"
import { TOOLS, credentialProxy } from "./permissions/policy.ts"
import { Dispatcher } from "./outbox/dispatcher.ts"
import { LabStore, openDatabase } from "./store/db.ts"
import type { EventPayload, LabMode, Snapshot } from "./store/types.ts"
import { Scheduler } from "./timers/scheduler.ts"
import { InboxWorker } from "./worker/worker.ts"

export type CreateLabOptions = {
  dbPath: string
  autoRecover?: boolean
  recoverDelayMs?: number
  holdWakes?: boolean
  now?: () => number
  env?: Record<string, string | undefined>
}

export class Lab {
  readonly dbPath: string
  readonly store: LabStore
  readonly dispatcher: Dispatcher
  readonly worker: InboxWorker
  readonly scheduler: Scheduler
  readonly autoRecover: boolean
  readonly recoverDelayMs: number
  readonly env: Record<string, string | undefined>
  holdWakes: boolean
  playing = false
  epoch = 0
  private clients = new Set<ReadableStreamDefaultController<string>>()
  private clock: () => number

  constructor(options: CreateLabOptions) {
    this.dbPath = options.dbPath
    mkdirSync(path.dirname(options.dbPath), { recursive: true })
    this.store = new LabStore(openDatabase(options.dbPath))
    this.dispatcher = new Dispatcher(this.store)
    this.autoRecover = options.autoRecover ?? false
    this.recoverDelayMs = options.recoverDelayMs ?? 900
    this.holdWakes = options.holdWakes ?? false
    this.env = options.env ?? process.env
    this.clock = options.now ?? (() => Date.now())
    this.worker = new InboxWorker(this)
    this.scheduler = new Scheduler(this)
    if (!this.store.meta("mode")) this.store.setMeta("mode", "mock")
    if (this.store.listMemory().length === 0) seedMemory(this.store, this.now(), this.mode)
  }

  now(): number {
    return this.clock()
  }

  get mode(): LabMode {
    return this.store.meta("mode") === "live" ? "live" : "mock"
  }

  get llm() {
    return readLlmEnv(this.env)
  }

  close(): void {
    this.scheduler.stop()
    this.store.close()
  }

  beat(beat: string, label: string, detail: string): void {
    const tag = this.mode === "mock" ? "MOCK" : "LIVE"
    this.store.addBeat({
      beat,
      label: `${tag} · ${label}`,
      detail,
      mode: this.mode,
      now: this.now(),
    })
    this.broadcast()
  }

  scheduleWake(): void {
    this.worker.schedule()
  }

  reset(): void {
    this.epoch += 1
    this.playing = false
    this.holdWakes = false
    this.clearData()
    this.broadcast()
  }

  private clearData(): void {
    const mode = this.mode
    this.store.reset(this.now())
    this.store.setMeta("mode", mode)
    seedMemory(this.store, this.now(), mode)
    this.dispatcher.clearTransport()
    this.worker.killAfterOutbox = false
    this.worker.id = crypto.randomUUID()
    this.worker.runs = 0
  }

  setMode(mode: LabMode): void {
    this.store.setMeta("mode", mode)
    this.broadcast()
    if (!this.holdWakes) this.worker.schedule()
  }

  async play(): Promise<void> {
    if (this.playing) return
    this.playing = true
    this.store.setMeta("mode", "mock")
    this.epoch += 1
    const token = this.epoch
    this.holdWakes = true
    this.clearData()
    this.playing = true
    this.broadcast()
    try {
      this.beat(
        "script",
        "Play scripted session",
        "MOCK fixtures only. No network. This is not Claude Managed Agents.",
      )
      acceptEvent(this, {
        source: WEBHOOK_SOURCE,
        sourceEventId: WEBHOOK_ID,
        payload: WEBHOOK_PAYLOAD,
      })
      if (!(await this.pause(token, 900))) return
      acceptEvent(this, {
        source: WEBHOOK_SOURCE,
        sourceEventId: WEBHOOK_ID,
        payload: WEBHOOK_PAYLOAD,
      })
      if (!(await this.pause(token, 800))) return
      for (const [index, text] of USER_MESSAGES.entries()) {
        acceptEvent(this, {
          source: "mock-user",
          sourceEventId: `mock-msg-${index + 1}`,
          payload: { kind: "user_message", mock: true, text },
        })
        if (!(await this.pause(token, 280))) return
      }
      if (!(await this.pause(token, 600))) return
      this.holdWakes = false
      await this.worker.wake()
      if (this.epoch !== token) return
      const fired = await this.waitForBeat("timer-fired", 8000)
      if (!fired) this.beat("error", "Follow-up timer did not reach the inbox", FOLLOW_UP_LABEL)
      await this.worker.whenIdle()
      if (!(await this.pause(token, 1600))) return
      const waiting = this.store.waitingSession()
      if (waiting) {
        acceptEvent(this, {
          source: "mock-approval",
          sourceEventId: `mock-approval-${waiting.id}`,
          payload: {
            kind: "approval",
            mock: true,
            decision: "approve",
            sessionId: waiting.id,
            tool: waiting.deferred_tool ?? "post_publicly",
            text: "MOCK approval: allow the public post",
          },
          resumeSessionId: waiting.id,
        })
        await this.worker.whenIdle()
      }
      if (!(await this.pause(token, 1100))) return
      this.worker.armKillAfterOutbox()
      acceptEvent(this, {
        source: WEBHOOK_SOURCE,
        sourceEventId: DIGEST_ID,
        payload: DIGEST_PAYLOAD,
      })
      await this.worker.whenIdle()
      const retried = await this.waitForBeat("retry-deduped", 6000)
      if (!retried) {
        this.beat("error", "Retry did not confirm a single delivery", DIGEST_ID)
      }
      await this.worker.whenIdle()
    } finally {
      if (this.epoch === token) {
        this.playing = false
        this.holdWakes = false
        this.broadcast()
      }
    }
  }

  snapshot(): Snapshot {
    const llm = this.llm
    const waiting = this.store.waitingSession()
    const timeline = this.store.listTimeline()
    const beats = new Set(timeline.map((row) => row.beat))
    const recorded = timeline.at(-1)?.mode ?? this.mode
    const tag = recorded === "mock" ? "MOCK" : "LIVE"
    return {
      mode: this.mode,
      playing: this.playing,
      worker: { state: this.store.lease().state, id: this.store.lease().worker_id },
      keyPresent: llm.keyPresent,
      modelConfigured: llm.modelConfigured,
      liveHelp:
        this.mode === "live" && !llm.ready
          ? "LIVE needs LLM_API_KEY and LLM_MODEL in .env (see .env.example). Optional LLM_BASE_URL defaults to https://api.openai.com/v1. Restart the server after editing .env. The browser never receives the key."
          : null,
      credentialProxy: credentialProxy(this.mode),
      allowlist: TOOLS.map((tool) => ({
        name: tool.name,
        disposition: tool.disposition,
        description: tool.description,
      })),
      timeline: timeline.map((row) => ({
        id: row.id,
        beat: row.beat,
        label: row.label,
        detail: row.detail,
        mode: row.mode,
        createdAt: row.created_at,
      })),
      inbox: this.store.listInbox().map((row) => ({
        id: row.id,
        source: row.source,
        sourceEventId: row.source_event_id,
        status: row.status,
        text: payloadText(row.payload),
        createdAt: row.created_at,
      })),
      timers: this.store.listTimers().map((row) => ({
        id: row.id,
        category: row.category,
        label: row.label,
        dueAt: row.due_at,
        recurrenceMs: row.recurrence_ms,
        status: row.status,
      })),
      outbox: this.store.listOutbox().map((row) => ({
        id: row.id,
        dedupeKey: row.dedupe_key,
        status: row.status,
        deliveryCount: row.delivery_count,
        body: row.body,
      })),
      deliveries: this.store.listDeliveries().map((row) => ({
        id: row.id,
        dedupeKey: row.dedupe_key,
        body: row.body,
        transport: row.transport,
        deliveredAt: row.delivered_at,
      })),
      memory: this.store.listMemory().map((row) => ({
        path: row.path,
        content: row.content,
        updatedAt: row.updated_at,
      })),
      deferred: waiting
        ? {
            sessionId: waiting.id,
            tool: waiting.deferred_tool ?? "",
            args: waiting.deferred_args ?? "",
          }
        : null,
      story: [
        { id: "ack", label: "Fast webhook ack", done: beats.has("ack") },
        { id: "dedupe", label: "Source-id dedupe", done: beats.has("dedupe") },
        {
          id: "batch",
          label: "Batched messages",
          done: timeline.some((row) => row.beat === "batch" && row.detail.includes("user_message")),
        },
        {
          id: "checkpoint",
          label: "Sleep/wake + memory checkpoint",
          done: beats.has("wake") && beats.has("checkpoint") && beats.has("sleep"),
        },
        { id: "timer", label: "Timer fired into inbox", done: beats.has("timer-fired") },
        { id: "deferred", label: "Deferred approval", done: beats.has("deferred") && beats.has("approval") },
        { id: "outbox", label: "Outbox delivered once", done: beats.has("delivered") },
        { id: "kill", label: "Kill → retry → one delivery", done: beats.has("retry-deduped") },
      ].map((item) => ({ ...item, label: `${tag} · ${item.label}` })),
    }
  }

  broadcast(): void {
    const payload = `data: ${JSON.stringify(this.snapshot())}\n\n`
    for (const client of this.clients) {
      try {
        client.enqueue(payload)
      } catch {
        this.clients.delete(client)
      }
    }
  }

  async fetch(req: Request, server?: { timeout(request: Request, seconds: number): void }): Promise<Response> {
    const url = new URL(req.url)
    if (req.method === "GET" && url.pathname === "/api/state") {
      return Response.json(this.snapshot())
    }
    if (req.method === "GET" && url.pathname === "/api/events") {
      server?.timeout(req, 0)
      let controller: ReadableStreamDefaultController<string> | null = null
      const stream = new ReadableStream<string>({
        start: (ctrl) => {
          controller = ctrl
          this.clients.add(ctrl)
          ctrl.enqueue(`data: ${JSON.stringify(this.snapshot())}\n\n`)
        },
        cancel: () => {
          if (controller) this.clients.delete(controller)
        },
      })
      return new Response(stream, {
        headers: {
          "Content-Type": "text/event-stream",
          "Cache-Control": "no-cache",
          Connection: "keep-alive",
        },
      })
    }
    if (req.method === "POST" && url.pathname === "/api/webhooks") {
      return webhookResponse(this, await readJson(req))
    }
    if (req.method === "POST" && url.pathname === "/api/messages") {
      const body = await readJson(req)
      const text = typeof body.text === "string" ? body.text.trim() : ""
      if (!text) return Response.json({ ok: false, error: "text is required" }, { status: 400 })
      const mock = this.mode === "mock"
      const event: IncomingEvent = {
        source: mock ? "mock-user" : "user",
        sourceEventId: `${mock ? "mock-manual-msg" : "msg"}-${crypto.randomUUID()}`,
        payload: {
          kind: "user_message",
          mock,
          text: mock && !text.includes("MOCK") ? `MOCK: ${text}` : text,
        },
      }
      const result = acceptEvent(this, event)
      return Response.json({ ok: true, ...result }, { status: 202 })
    }
    if (req.method === "POST" && url.pathname === "/api/timers/follow-up") {
      const body = await readJson(req)
      const raw = typeof body.label === "string" && body.label.trim() ? body.label.trim() : "follow-up from the console"
      const tag = this.mode === "mock" ? "MOCK" : "LIVE"
      const label = raw.includes(tag) ? raw : `${tag} ${raw}`
      this.store.insertTimer({
        category: "follow_up",
        label,
        dueAt: this.now() + 3000,
        recurrenceMs: null,
        payload: JSON.stringify({ kind: "timer", mock: this.mode === "mock", text: label, label }),
        now: this.now(),
      })
      this.beat("timer-armed", "Armed a follow-up from the console", label)
      return Response.json({ ok: true }, { status: 202 })
    }
    if (req.method === "POST" && url.pathname === "/api/play") {
      if (!this.playing) void this.play()
      return Response.json({ ok: true, mode: "mock" })
    }
    if (req.method === "POST" && url.pathname === "/api/kill") {
      this.worker.kill()
      return Response.json({ ok: true })
    }
    if (req.method === "POST" && url.pathname === "/api/reset") {
      this.reset()
      return Response.json(this.snapshot())
    }
    if (req.method === "POST" && url.pathname === "/api/mode") {
      const body = await readJson(req)
      const mode = body.mode === "live" ? "live" : "mock"
      this.setMode(mode)
      return Response.json(this.snapshot())
    }
    if (req.method === "POST" && url.pathname === "/api/approvals") {
      const body = await readJson(req)
      const sessionId = typeof body.sessionId === "string" ? body.sessionId : ""
      const decision = body.decision === "deny" ? "deny" : "approve"
      if (!sessionId) return Response.json({ ok: false, error: "sessionId is required" }, { status: 400 })
      const session = this.store.session(sessionId)
      const mock = this.mode === "mock"
      const result = acceptEvent(this, {
        source: mock ? "mock-approval" : "approval",
        sourceEventId: `${mock ? "mock-approval" : "approval"}-${sessionId}-${decision}`,
        payload: {
          kind: "approval",
          mock,
          decision,
          sessionId,
          tool: session?.deferred_tool ?? "post_publicly",
          text: mock
            ? `MOCK approval: ${decision}`
            : `Approval: ${decision}`,
        },
        resumeSessionId: sessionId,
      })
      return Response.json({ ok: true, ...result }, { status: 202 })
    }
    return new Response("Not found", { status: 404 })
  }

  private async pause(token: number, ms: number): Promise<boolean> {
    await Bun.sleep(ms)
    return this.epoch === token
  }

  private async waitForBeat(beat: string, timeoutMs: number): Promise<boolean> {
    const start = Date.now()
    while (Date.now() - start < timeoutMs) {
      if (this.store.hasBeat(beat)) return true
      await Bun.sleep(40)
    }
    return this.store.hasBeat(beat)
  }
}

export function createLab(options: CreateLabOptions): Lab {
  return new Lab(options)
}

function payloadText(raw: string): string {
  try {
    const payload = JSON.parse(raw) as EventPayload
    return payload.text ?? payload.kind
  } catch {
    return raw
  }
}

async function readJson(req: Request): Promise<Record<string, unknown>> {
  try {
    const value = (await req.json()) as unknown
    if (!value || typeof value !== "object" || Array.isArray(value)) return {}
    return value as Record<string, unknown>
  } catch {
    return {}
  }
}
