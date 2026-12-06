import type { AgentEffects, AgentEvent, AgentResult } from "./types.ts"
import { INDEX_PATH, INSTRUCTIONS_PATH, REPORTED_PATH } from "../memory/files.ts"
import { TOOLS, credentialProxy, dispositionFor } from "../permissions/policy.ts"

export const DEFAULT_LLM_BASE_URL = "https://api.openai.com/v1"

export function readLlmEnv(env: Record<string, string | undefined>): {
  key: string
  model: string
  baseUrl: string
  keyPresent: boolean
  modelConfigured: boolean
  ready: boolean
} {
  const key = env.LLM_API_KEY?.trim() ?? ""
  const model = env.LLM_MODEL?.trim() ?? ""
  const baseUrl = env.LLM_BASE_URL?.trim() || DEFAULT_LLM_BASE_URL
  return {
    key,
    model,
    baseUrl,
    keyPresent: key.length > 0,
    modelConfigured: model.length > 0,
    ready: key.length > 0 && model.length > 0,
  }
}

type ChatMessage = Record<string, unknown>

type ToolCall = {
  id?: string
  type?: string
  function?: { name?: string; arguments?: string }
}

/**
 * Live runner. This is the only place the lab calls the network, and only
 * when the server holds both a key and a model name. The browser never sees the key.
 * A missing or malformed tool call does not invent a send, a timer, or a memory write.
 */
export async function runLive(
  events: AgentEvent[],
  fx: AgentEffects,
  config: { apiKey: string; model: string; baseUrl: string },
): Promise<AgentResult> {
  const instructions = fx.readMemory(INSTRUCTIONS_PATH)
  const reported = fx.readMemory(REPORTED_PATH)
  const index = fx.readMemory(INDEX_PATH)
  fx.beat(
    "memory-read",
    "Loaded instructions, reported, and index",
    "LIVE files loaded before the model call",
  )

  const approval = events.find((event) => event.payload.kind === "approval")
  if (approval) return finishApproval(approval, fx)

  const sessionId = fx.openSession()
  const messages: ChatMessage[] = [
    {
      role: "system",
      content: [
        "You are the lab's always-on agent in LIVE mode.",
        "This is a custom build of the published pattern. It is not Claude Managed Agents.",
        "Side effects happen only when you call a tool. Do not claim you sent, stored, or scheduled anything a tool did not confirm.",
        "Prefer one short summary over a burst of notices.",
        "post_publicly and send_external_mail are not auto-approved. Calling one ends the run.",
        "",
        "instructions.md:",
        instructions,
        "",
        "reported.md:",
        reported,
        "",
        "index.md:",
        index,
      ].join("\n"),
    },
    {
      role: "user",
      content: `Inbox events for this run:\n${JSON.stringify(
        events.map((event) => ({
          source: event.source,
          sourceEventId: event.sourceEventId,
          payload: event.payload,
        })),
      )}`,
    },
  ]

  let outboxKey: string | undefined
  let outboxCreated: boolean | undefined
  let modelText = ""

  for (let step = 0; step < 6; step += 1) {
    const message = await complete(messages, config)
    messages.push(message)
    if (typeof message.content === "string" && message.content.trim()) {
      modelText = message.content
      fx.beat("model", "Model reply", message.content.slice(0, 600))
    }
    const calls = Array.isArray(message.tool_calls) ? (message.tool_calls as ToolCall[]) : []
    if (calls.length === 0) break

    for (const call of calls) {
      const name = call.function?.name ?? ""
      const parsed = parseArgs(call.function?.arguments)
      if (!parsed.ok) {
        messages.push({
          role: "tool",
          tool_call_id: call.id ?? "missing",
          content: `Invalid arguments for ${name || "unknown tool"}. No side effect was performed.`,
        })
        fx.beat("tool", "Ignored a malformed tool call", `LIVE ${name || "unknown"}`)
        continue
      }
      const outcome = applyTool(name, parsed.value, fx, sessionId)
      if (outcome.deferred) {
        return { decision: "deferred", sessionId, modelText }
      }
      if (outcome.outboxKey) {
        outboxKey = outcome.outboxKey
        outboxCreated = outcome.outboxCreated
      }
      messages.push({
        role: "tool",
        tool_call_id: call.id ?? "missing",
        content: outcome.content,
      })
    }
  }

  if (!outboxKey) {
    fx.beat(
      "send-nothing",
      "Outbox decision: send nothing",
      modelText
        ? "LIVE the model stopped without enqueue_outbox. The reply was not copied into the outbox."
        : "LIVE the model produced no outbox tool call.",
    )
    fx.closeSession(sessionId)
    return { decision: "send_nothing", sessionId, modelText }
  }
  fx.closeSession(sessionId)
  return { decision: "send", sessionId, outboxKey, outboxCreated, modelText }
}

function finishApproval(event: AgentEvent, fx: AgentEffects): AgentResult {
  const sessionId = event.payload.sessionId ?? event.resumeSessionId ?? ""
  const resumed = sessionId ? fx.resumeSession(sessionId) : false
  if (!resumed) {
    fx.beat("send-nothing", "Approval did not match a waiting session", "LIVE nothing sent")
    return { decision: "send_nothing", sessionId: sessionId || fx.openSession() }
  }
  if (event.payload.decision === "deny") {
    fx.closeSession(sessionId)
    fx.beat("send-nothing", "Approval denied — send nothing", `LIVE closed ${sessionId}`)
    return { decision: "send_nothing", sessionId }
  }
  const proxy = credentialProxy("live")
  fx.beat("approval", "Approval resumed the session", proxy.note)
  const saved = fx.readMemory(`sessions/${sessionId}.deferred.json`)
  if (!saved) {
    fx.beat(
      "send-nothing",
      "Approved, but the saved tool call was missing",
      "LIVE nothing was invented to fill the gap.",
    )
    fx.closeSession(sessionId)
    return { decision: "send_nothing", sessionId }
  }
  let body = ""
  try {
    const parsed = JSON.parse(saved) as { body?: unknown; text?: unknown }
    if (typeof parsed.body === "string") body = parsed.body
    else if (typeof parsed.text === "string") body = parsed.text
  } catch {
    body = ""
  }
  if (!body) {
    fx.beat("send-nothing", "Approved tool call had no message body", "LIVE nothing sent")
    fx.closeSession(sessionId)
    return { decision: "send_nothing", sessionId }
  }
  const key = `live:outbox:${sessionId}`
  const enq = fx.enqueueOutbox(key, body)
  fx.beat("outbox", "Enqueued the approved outbox row", `LIVE dedupe key ${key}`)
  fx.closeSession(sessionId)
  return { decision: "send", sessionId, outboxKey: key, outboxCreated: enq.created }
}

function applyTool(
  name: string,
  args: Record<string, unknown>,
  fx: AgentEffects,
  sessionId: string,
): { content: string; deferred?: boolean; outboxKey?: string; outboxCreated?: boolean } {
  const disposition = dispositionFor(name)
  if (disposition === "block") {
    fx.beat("tool", "Blocked a tool that is not on the allowlist", `LIVE ${name}`)
    return { content: `${name} is not on the allowlist. No side effect was performed.` }
  }
  if (disposition === "defer") {
    const encoded = JSON.stringify(args)
    fx.writeMemory(`sessions/${sessionId}.deferred.json`, encoded)
    fx.defer(sessionId, name, encoded)
    fx.beat("deferred", "Run ended on a deferred tool call", `LIVE ${name}`)
    return { content: "deferred", deferred: true }
  }
  if (name === "read_memory") {
    const path = typeof args.path === "string" ? args.path : ""
    if (!path) return { content: "path is required. Nothing was read." }
    const content = fx.readMemory(path)
    fx.beat("tool", "Read a memory file", `LIVE ${path}`)
    return { content: content || "(empty)" }
  }
  if (name === "write_memory") {
    const path = typeof args.path === "string" ? args.path : ""
    const content = typeof args.content === "string" ? args.content : ""
    if (!path || !content) return { content: "path and content are required. Nothing was written." }
    fx.writeMemory(path, content)
    fx.beat("checkpoint", "Checkpointed a memory file", `LIVE ${path}`)
    return { content: `wrote ${path}` }
  }
  if (name === "set_timer") {
    const category = args.category === "schedule" ? "schedule" : args.category === "follow_up" ? "follow_up" : ""
    const label = typeof args.label === "string" ? args.label : ""
    const dueInMs = typeof args.due_in_ms === "number" ? args.due_in_ms : Number.NaN
    if (!category || !label || !Number.isFinite(dueInMs)) {
      return { content: "category, label, and due_in_ms are required. No timer was armed." }
    }
    fx.armTimer({
      category,
      label,
      dueInMs,
      recurrenceMs: typeof args.recurrence_ms === "number" ? args.recurrence_ms : undefined,
      text: label,
    })
    fx.beat("timer-armed", "Armed a timer from the model", `LIVE ${label}`)
    return { content: `armed ${category}` }
  }
  if (name === "enqueue_outbox") {
    const dedupeKey = typeof args.dedupe_key === "string" ? args.dedupe_key : ""
    const body = typeof args.body === "string" ? args.body : ""
    if (!dedupeKey || !body) {
      return { content: "dedupe_key and body are required. Nothing was enqueued." }
    }
    const enq = fx.enqueueOutbox(dedupeKey, body)
    fx.beat("outbox", "Enqueued an outbox row", `LIVE dedupe key ${dedupeKey}`)
    return { content: enq.created ? "enqueued" : "duplicate key, not enqueued again", outboxKey: dedupeKey, outboxCreated: enq.created }
  }
  return { content: "No side effect was performed." }
}

function parseArgs(raw: string | undefined): { ok: true; value: Record<string, unknown> } | { ok: false } {
  if (!raw) return { ok: true, value: {} }
  try {
    const value = JSON.parse(raw) as unknown
    if (!value || typeof value !== "object" || Array.isArray(value)) return { ok: false }
    return { ok: true, value: value as Record<string, unknown> }
  } catch {
    return { ok: false }
  }
}

async function complete(messages: ChatMessage[], config: { apiKey: string; model: string; baseUrl: string }): Promise<ChatMessage> {
  const base = config.baseUrl.replace(/\/$/, "")
  const response = await fetch(`${base}/chat/completions`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${config.apiKey}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      model: config.model,
      messages,
      tools: TOOLS.map((tool) => ({
        type: "function",
        function: {
          name: tool.name,
          description: tool.description,
          parameters: parametersFor(tool.name),
        },
      })),
      tool_choice: "auto",
    }),
  })
  if (!response.ok) {
    const detail = await response.text()
    throw new Error(`LIVE chat completions failed (${response.status}): ${detail.slice(0, 300)}`)
  }
  const data = (await response.json()) as { choices?: { message?: ChatMessage }[] }
  const message = data.choices?.[0]?.message
  if (!message) throw new Error("LIVE response did not include a message.")
  return message
}

function parametersFor(name: string): Record<string, unknown> {
  if (name === "read_memory") {
    return {
      type: "object",
      properties: { path: { type: "string" } },
      required: ["path"],
    }
  }
  if (name === "write_memory") {
    return {
      type: "object",
      properties: { path: { type: "string" }, content: { type: "string" } },
      required: ["path", "content"],
    }
  }
  if (name === "set_timer") {
    return {
      type: "object",
      properties: {
        category: { type: "string", enum: ["follow_up", "schedule"] },
        label: { type: "string" },
        due_in_ms: { type: "number" },
        recurrence_ms: { type: "number" },
      },
      required: ["category", "label", "due_in_ms"],
    }
  }
  if (name === "enqueue_outbox") {
    return {
      type: "object",
      properties: { dedupe_key: { type: "string" }, body: { type: "string" } },
      required: ["dedupe_key", "body"],
    }
  }
  return {
    type: "object",
    properties: { text: { type: "string" }, body: { type: "string" } },
  }
}
