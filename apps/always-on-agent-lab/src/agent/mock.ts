import type { AgentEffects, AgentEvent, AgentResult } from "./types.ts"
import {
  APPROVED_DEDUPE_KEY,
  digestDedupeKey,
  FOLLOW_UP_DELAY_MS,
  FOLLOW_UP_LABEL,
} from "../fixtures/scripted-session.ts"
import {
  INDEX_PATH,
  INSTRUCTIONS_PATH,
  NOTES_PATH,
  PROGRESS_PATH,
  REPORTED_PATH,
} from "../memory/files.ts"
import { credentialProxy, dispositionFor } from "../permissions/policy.ts"

/**
 * Deterministic stand-in for the agent loop. Mock mode never calls fetch,
 * an LLM, or any other network endpoint. Every string it writes is a fixture.
 */
export function runMock(events: AgentEvent[], fx: AgentEffects): AgentResult {
  const loaded = {
    instructions: fx.readMemory(INSTRUCTIONS_PATH),
    reported: fx.readMemory(REPORTED_PATH),
    index: fx.readMemory(INDEX_PATH),
  }
  fx.beat(
    "memory-read",
    "Loaded instructions, reported, and index",
    `MOCK files · instructions ${loaded.instructions.length} chars · reported ${loaded.reported.length} chars · index ${loaded.index.length} chars`,
  )

  const kinds = new Set(events.map((event) => event.payload.kind))
  if (kinds.has("approval")) return runApproval(events, fx)
  if (kinds.has("digest")) return runDigest(events, fx)
  if (kinds.has("timer")) return runTimer(events, fx)
  return runBatch(events, fx)
}

function runBatch(events: AgentEvent[], fx: AgentEffects): AgentResult {
  const sessionId = fx.openSession()
  const userCount = events.filter((event) => event.payload.kind === "user_message").length
  const progress = `MOCK

# Deploy note

- Pointer: mock-webhook/mock-evt-deploy-1 (the inbox row is the event; this file is not a second system of record).
- Batched one mock webhook with ${userCount} mock user messages.
- Stayed quiet on this run. Nothing was sent.
- A follow-up timer brings the note back. A public post waits for approval.
`
  fx.writeMemory(PROGRESS_PATH, progress)
  const reported = fx.readMemory(REPORTED_PATH)
  fx.writeMemory(
    REPORTED_PATH,
    `${reported.trimEnd()}\nMOCK — run checkpoint: batched the deploy hook and ${userCount} notes; nothing sent yet.\n`,
  )
  fx.writeMemory(NOTES_PATH, `MOCK\n\nThe user asked to batch the deploy note and keep the first reply quiet.\n`)
  fx.writeMemory(
    INDEX_PATH,
    `MOCK\n\n- ${NOTES_PATH}\n- ${REPORTED_PATH}\n- ${INSTRUCTIONS_PATH}\n- ${PROGRESS_PATH}\n`,
  )
  fx.beat(
    "checkpoint",
    "Checkpointed progress and reported, then the run can sleep",
    `MOCK wrote ${PROGRESS_PATH} and updated ${REPORTED_PATH}`,
  )
  fx.armTimer({
    category: "follow_up",
    label: FOLLOW_UP_LABEL,
    dueInMs: FOLLOW_UP_DELAY_MS,
    text: FOLLOW_UP_LABEL,
  })
  fx.beat("timer-armed", "Armed a follow-up timer", FOLLOW_UP_LABEL)
  fx.beat(
    "send-nothing",
    "Outbox decision: send nothing",
    "MOCK stays quiet on the first run. One summary comes later, not a burst.",
  )
  fx.closeSession(sessionId)
  return { decision: "send_nothing", sessionId }
}

function runTimer(events: AgentEvent[], fx: AgentEffects): AgentResult {
  const sessionId = fx.openSession()
  const label = events[0]?.payload.label ?? events[0]?.payload.text ?? "MOCK timer"
  const progress = fx.readMemory(PROGRESS_PATH)
  fx.beat(
    "memory-read",
    "Pulled the task progress file the index pointed at",
    progress ? `MOCK read ${PROGRESS_PATH} for ${label}` : `MOCK ${PROGRESS_PATH} was empty (${label})`,
  )
  const tool = "post_publicly"
  const decision = dispositionFor(tool)
  const args = JSON.stringify({ text: "MOCK: publish the deploy note" })
  fx.beat(
    "tool",
    `${tool} is ${decision === "defer" ? "not on the auto allowlist" : decision}`,
    "MOCK risky tool waits for approval. The credential proxy is not asked to inject anything.",
  )
  if (decision !== "allow") {
    fx.defer(sessionId, tool, args)
    fx.beat(
      "deferred",
      "Run ended on a deferred tool call",
      `MOCK ${tool} saved mid-call on ${sessionId}. The worker can pick up other events while this waits.`,
    )
    return { decision: "deferred", sessionId }
  }
  return { decision: "send_nothing", sessionId }
}

function runApproval(events: AgentEvent[], fx: AgentEffects): AgentResult {
  const approval = events.find((event) => event.payload.kind === "approval")
  const sessionId = approval?.payload.sessionId ?? approval?.resumeSessionId ?? ""
  const resumed = sessionId ? fx.resumeSession(sessionId) : false
  if (!approval || !resumed) {
    fx.beat("send-nothing", "Approval did not match a waiting session", "MOCK nothing sent")
    return { decision: "send_nothing", sessionId: sessionId || fx.openSession() }
  }
  if (approval.payload.decision === "deny") {
    fx.closeSession(sessionId)
    fx.beat("send-nothing", "Approval denied — send nothing", `MOCK closed ${sessionId}`)
    return { decision: "send_nothing", sessionId }
  }
  const proxy = credentialProxy("mock")
  fx.beat(
    "approval",
    "Approval resumed the session",
    `${proxy.note} Tool ${approval.payload.tool ?? "post_publicly"} may proceed.`,
  )
  const body =
    "MOCK summary: the public post was approved. One notice, not a burst."
  const enq = fx.enqueueOutbox(APPROVED_DEDUPE_KEY, body)
  const reported = fx.readMemory(REPORTED_PATH)
  fx.writeMemory(
    REPORTED_PATH,
    `${reported.trimEnd()}\nMOCK — reported the single approved summary. Do not send it again.\n`,
  )
  fx.beat("outbox", "Enqueued one outbox row", `MOCK dedupe key ${APPROVED_DEDUPE_KEY}`)
  fx.closeSession(sessionId)
  return {
    decision: "send",
    sessionId,
    outboxKey: APPROVED_DEDUPE_KEY,
    outboxCreated: enq.created,
  }
}

function runDigest(events: AgentEvent[], fx: AgentEffects): AgentResult {
  const sessionId = fx.openSession()
  const sourceEventId = events[0]?.sourceEventId ?? "mock-evt-digest-1"
  const key = digestDedupeKey(sourceEventId)
  const body = "MOCK digest: one delivery, even if the worker is killed."
  const enq = fx.enqueueOutbox(key, body)
  fx.beat(
    "outbox",
    enq.created ? "Enqueued the digest outbox row" : "Digest dedupe key already existed",
    `MOCK dedupe key ${key}`,
  )
  fx.closeSession(sessionId)
  return { decision: "send", sessionId, outboxKey: key, outboxCreated: enq.created }
}
