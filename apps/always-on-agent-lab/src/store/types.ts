export type LabMode = "mock" | "live"

export type InboxStatus = "pending" | "in_flight" | "done"

export type TimerCategory = "follow_up" | "schedule"

export type TimerStatus = "armed" | "done"

export type OutboxStatus = "pending" | "delivered" | "suppressed"

export type WorkerState = "asleep" | "running" | "crashed" | "restarting"

export type EventKind = "webhook" | "user_message" | "timer" | "approval" | "digest"

export type EventPayload = {
  kind: EventKind
  mock?: boolean
  text?: string
  decision?: "approve" | "deny"
  sessionId?: string
  tool?: string
  category?: string
  label?: string
  timerId?: number
}

export type InboxRow = {
  id: number
  source: string
  source_event_id: string
  payload: string
  status: InboxStatus
  resume_session_id: string | null
  worker_id: string | null
  created_at: number
  updated_at: number
}

export type TimerRow = {
  id: number
  category: TimerCategory
  label: string
  due_at: number
  recurrence_ms: number | null
  status: TimerStatus
  payload: string
  created_at: number
  updated_at: number
}

export type MemoryRow = {
  path: string
  content: string
  updated_at: number
}

export type OutboxRow = {
  id: number
  dedupe_key: string
  status: OutboxStatus
  delivery_count: number
  body: string
  created_at: number
  updated_at: number
}

export type DeliveryRow = {
  id: number
  dedupe_key: string
  body: string
  transport: string
  delivered_at: number
}

export type TimelineRow = {
  id: number
  beat: string
  label: string
  detail: string
  mode: LabMode
  created_at: number
}

export type LeaseRow = {
  id: number
  worker_id: string | null
  state: WorkerState
  heartbeat_at: number
  updated_at: number
}

export type SessionRow = {
  id: string
  transcript: string
  status: "open" | "waiting" | "closed"
  deferred_tool: string | null
  deferred_args: string | null
  created_at: number
  updated_at: number
}

export type ClaimedBatch = {
  rows: InboxRow[]
  reclaimed: boolean
}

export type Snapshot = {
  mode: LabMode
  playing: boolean
  worker: { state: WorkerState; id: string | null }
  keyPresent: boolean
  modelConfigured: boolean
  liveHelp: string | null
  credentialProxy: { present: true; secret: null; note: string }
  allowlist: { name: string; disposition: "allow" | "defer"; description: string }[]
  timeline: { id: number; beat: string; label: string; detail: string; mode: LabMode; createdAt: number }[]
  inbox: { id: number; source: string; sourceEventId: string; status: InboxStatus; text: string; createdAt: number }[]
  timers: {
    id: number
    category: TimerCategory
    label: string
    dueAt: number
    recurrenceMs: number | null
    status: TimerStatus
  }[]
  outbox: { id: number; dedupeKey: string; status: OutboxStatus; deliveryCount: number; body: string }[]
  deliveries: { id: number; dedupeKey: string; body: string; transport: string; deliveredAt: number }[]
  memory: { path: string; content: string; updatedAt: number }[]
  deferred: { sessionId: string; tool: string; args: string } | null
  story: { id: string; label: string; done: boolean }[]
}
