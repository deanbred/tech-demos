import type { EventPayload } from "../store/types.ts"
import type { Lab } from "../lab.ts"

export type IncomingEvent = {
  source: string
  sourceEventId: string
  payload: EventPayload
  resumeSessionId?: string | null
}

export type AcceptResult = {
  status: 202
  duplicate: boolean
  id: number
}

export function acceptEvent(lab: Lab, event: IncomingEvent, notice?: "timer"): AcceptResult {
  const now = lab.now()
  const result = lab.store.insertInbox({
    source: event.source,
    sourceEventId: event.sourceEventId,
    payload: JSON.stringify(event.payload),
    resumeSessionId: event.resumeSessionId ?? null,
    now,
  })
  if (!result.inserted) {
    lab.beat(
      "dedupe",
      "Duplicate source-id accepted — no second inbox row and no second run",
      `${event.source} / ${event.sourceEventId}`,
    )
    return { status: 202, duplicate: true, id: result.id }
  }
  if (notice === "timer") {
    lab.beat(
      "timer-fired",
      "Scheduler wrote a due timer into the inbox, then the worker can wake",
      `${event.source} / ${event.sourceEventId} · ${event.payload.text ?? event.payload.label ?? ""}`,
    )
  } else {
    lab.beat(
      "ack",
      "Acknowledged after a durable inbox write, before the worker run",
      `${event.source} / ${event.sourceEventId} · ${event.payload.text ?? event.payload.kind}`,
    )
  }
  lab.scheduleWake()
  return { status: 202, duplicate: false, id: result.id }
}

export function webhookResponse(lab: Lab, body: unknown): Response {
  const parsed = parseIncoming(body, lab.mode === "mock")
  if (!parsed.ok) {
    return Response.json({ ok: false, error: parsed.error }, { status: 400 })
  }
  const result = acceptEvent(lab, parsed.event)
  return Response.json(
    {
      ok: true,
      status: result.status,
      duplicate: result.duplicate,
      id: result.id,
      mode: lab.mode,
    },
    { status: 202 },
  )
}

function parseIncoming(
  body: unknown,
  forceMockLabel: boolean,
): { ok: true; event: IncomingEvent } | { ok: false; error: string } {
  if (!body || typeof body !== "object") return { ok: false, error: "Expected a JSON object." }
  const record = body as Record<string, unknown>
  const source = typeof record.source === "string" ? record.source.trim() : ""
  const sourceEventId =
    typeof record.sourceEventId === "string" ? record.sourceEventId.trim() : ""
  const payload = record.payload
  if (!source || !sourceEventId) {
    return { ok: false, error: "source and sourceEventId are required." }
  }
  if (!payload || typeof payload !== "object") {
    return { ok: false, error: "payload object is required." }
  }
  const parsed = payload as EventPayload
  if (forceMockLabel && parsed.mock !== true && !source.startsWith("mock")) {
    return { ok: false, error: "Mock mode only accepts mock sources." }
  }
  const resume =
    typeof record.resumeSessionId === "string" ? record.resumeSessionId : null
  return {
    ok: true,
    event: { source, sourceEventId, payload: parsed, resumeSessionId: resume },
  }
}
