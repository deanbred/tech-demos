import type { EventPayload } from "../store/types.ts"

export type AgentEvent = {
  id: number
  source: string
  sourceEventId: string
  payload: EventPayload
  resumeSessionId: string | null
  reclaimed: boolean
}

export type AgentDecision = "send" | "send_nothing" | "deferred"

export type AgentResult = {
  decision: AgentDecision
  sessionId: string
  outboxKey?: string
  outboxCreated?: boolean
  modelText?: string
  blocked?: boolean
}

export type AgentEffects = {
  now: () => number
  mode: "mock" | "live"
  readMemory: (path: string) => string
  writeMemory: (path: string, content: string) => void
  armTimer: (input: {
    category: "follow_up" | "schedule"
    label: string
    dueInMs: number
    recurrenceMs?: number
    text: string
  }) => void
  enqueueOutbox: (dedupeKey: string, body: string) => { created: boolean }
  openSession: () => string
  resumeSession: (sessionId: string) => boolean
  defer: (sessionId: string, tool: string, args: string) => void
  closeSession: (sessionId: string) => void
  beat: (beat: string, label: string, detail: string) => void
}
