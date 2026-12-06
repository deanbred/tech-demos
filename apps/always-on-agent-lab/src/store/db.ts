import { Database } from "bun:sqlite"
import type {
  ClaimedBatch,
  DeliveryRow,
  InboxRow,
  LeaseRow,
  MemoryRow,
  OutboxRow,
  SessionRow,
  TimelineRow,
  TimerRow,
  WorkerState,
} from "./types.ts"

const SCHEMA = `
CREATE TABLE IF NOT EXISTS inbox (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  source TEXT NOT NULL,
  source_event_id TEXT NOT NULL,
  payload TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending',
  resume_session_id TEXT,
  worker_id TEXT,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  UNIQUE (source, source_event_id)
);
CREATE TABLE IF NOT EXISTS timers (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  category TEXT NOT NULL,
  label TEXT NOT NULL,
  due_at INTEGER NOT NULL,
  recurrence_ms INTEGER,
  status TEXT NOT NULL,
  payload TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS memory_files (
  path TEXT PRIMARY KEY,
  content TEXT NOT NULL,
  updated_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS outbox (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  dedupe_key TEXT NOT NULL UNIQUE,
  status TEXT NOT NULL,
  delivery_count INTEGER NOT NULL DEFAULT 0,
  body TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS deliveries (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  dedupe_key TEXT NOT NULL,
  body TEXT NOT NULL,
  transport TEXT NOT NULL,
  delivered_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS timeline (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  beat TEXT NOT NULL,
  label TEXT NOT NULL,
  detail TEXT NOT NULL,
  mode TEXT NOT NULL,
  created_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS worker_lease (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  worker_id TEXT,
  state TEXT NOT NULL,
  heartbeat_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS sessions (
  id TEXT PRIMARY KEY,
  transcript TEXT NOT NULL,
  status TEXT NOT NULL,
  deferred_tool TEXT,
  deferred_args TEXT,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS meta (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL
);
`

export function openDatabase(path: string): Database {
  const db = new Database(path, { create: true })
  db.run("PRAGMA journal_mode = WAL;")
  db.run("PRAGMA busy_timeout = 3000;")
  db.run(SCHEMA)
  db.run(
    `INSERT OR IGNORE INTO worker_lease (id, worker_id, state, heartbeat_at, updated_at)
     VALUES (1, NULL, 'asleep', 0, ?)`,
    [Date.now()],
  )
  return db
}

export class LabStore {
  db: Database

  constructor(db: Database) {
    this.db = db
  }

  close(): void {
    this.db.close()
  }

  reset(now: number): void {
    const tx = this.db.transaction(() => {
      this.db.run("DELETE FROM inbox")
      this.db.run("DELETE FROM timers")
      this.db.run("DELETE FROM memory_files")
      this.db.run("DELETE FROM outbox")
      this.db.run("DELETE FROM deliveries")
      this.db.run("DELETE FROM timeline")
      this.db.run("DELETE FROM sessions")
      this.db.run(
        `UPDATE worker_lease SET worker_id = NULL, state = 'asleep', heartbeat_at = 0, updated_at = ? WHERE id = 1`,
        [now],
      )
      this.db.run("DELETE FROM meta WHERE key = 'session_seq'")
    })
    tx()
  }

  meta(key: string): string | null {
    const row = this.db.prepare("SELECT value FROM meta WHERE key = ?").get(key) as
      | { value: string }
      | null
    return row?.value ?? null
  }

  setMeta(key: string, value: string): void {
    this.db
      .prepare(
        `INSERT INTO meta (key, value) VALUES (?, ?)
         ON CONFLICT(key) DO UPDATE SET value = excluded.value`,
      )
      .run(key, value)
  }

  insertInbox(input: {
    source: string
    sourceEventId: string
    payload: string
    resumeSessionId: string | null
    now: number
  }): { inserted: boolean; id: number } {
    const info = this.db
      .prepare(
        `INSERT OR IGNORE INTO inbox
          (source, source_event_id, payload, status, resume_session_id, created_at, updated_at)
         VALUES (?, ?, ?, 'pending', ?, ?, ?)`,
      )
      .run(
        input.source,
        input.sourceEventId,
        input.payload,
        input.resumeSessionId,
        input.now,
        input.now,
      )
    const row = this.db
      .prepare("SELECT id FROM inbox WHERE source = ? AND source_event_id = ?")
      .get(input.source, input.sourceEventId) as { id: number }
    return { inserted: info.changes === 1, id: row.id }
  }

  inboxCount(): number {
    const row = this.db.prepare("SELECT COUNT(*) AS n FROM inbox").get() as { n: number }
    return row.n
  }

  inboxBySource(source: string, sourceEventId: string): InboxRow | null {
    return (
      (this.db
        .prepare("SELECT * FROM inbox WHERE source = ? AND source_event_id = ?")
        .get(source, sourceEventId) as InboxRow | null) ?? null
    )
  }

  listInbox(): InboxRow[] {
    return this.db.prepare("SELECT * FROM inbox ORDER BY id ASC").all() as InboxRow[]
  }

  claimBatch(workerId: string, now: number): ClaimedBatch {
    const claim = this.db.transaction(() => {
      const rows = this.db
        .prepare(
          `SELECT * FROM inbox
           WHERE status = 'pending' OR (status = 'in_flight' AND worker_id IS NULL)
           ORDER BY id ASC`,
        )
        .all() as InboxRow[]
      if (rows.length === 0) return { rows: [], reclaimed: false }
      const first = rows[0]
      if (!first) return { rows: [], reclaimed: false }
      const batch = first.resume_session_id
        ? rows.filter((row) => row.resume_session_id === first.resume_session_id)
        : rows.filter((row) => row.resume_session_id == null)
      const reclaimed = batch.some((row) => row.status === "in_flight")
      for (const row of batch) {
        this.db
          .run(
            `UPDATE inbox SET status = 'in_flight', worker_id = ?, updated_at = ? WHERE id = ?`,
            [workerId, now, row.id],
          )
      }
      const ids = batch.map((row) => row.id)
      const claimed = this.db
        .prepare(`SELECT * FROM inbox WHERE id IN (${ids.map(() => "?").join(",")}) ORDER BY id ASC`)
        .all(...ids) as InboxRow[]
      return { rows: claimed, reclaimed }
    })
    return claim()
  }

  hasClaimable(): boolean {
    const row = this.db
      .prepare(
        `SELECT id FROM inbox
         WHERE status = 'pending' OR (status = 'in_flight' AND worker_id IS NULL)
         LIMIT 1`,
      )
      .get() as { id: number } | null
    return row != null
  }

  markDone(ids: number[], now: number): void {
    for (const id of ids) {
      this.db.run(`UPDATE inbox SET status = 'done', updated_at = ? WHERE id = ?`, [now, id])
    }
  }

  releaseToPending(ids: number[], now: number): void {
    for (const id of ids) {
      this.db.run(
        `UPDATE inbox SET status = 'pending', worker_id = NULL, updated_at = ? WHERE id = ?`,
        [now, id],
      )
    }
  }

  insertTimer(input: {
    category: "follow_up" | "schedule"
    label: string
    dueAt: number
    recurrenceMs: number | null
    payload: string
    now: number
  }): number {
    const info = this.db
      .prepare(
        `INSERT INTO timers (category, label, due_at, recurrence_ms, status, payload, created_at, updated_at)
         VALUES (?, ?, ?, ?, 'armed', ?, ?, ?)`,
      )
      .run(
        input.category,
        input.label,
        input.dueAt,
        input.recurrenceMs,
        input.payload,
        input.now,
        input.now,
      )
    return Number(info.lastInsertRowid)
  }

  dueTimers(now: number): TimerRow[] {
    return this.db
      .prepare(`SELECT * FROM timers WHERE status = 'armed' AND due_at <= ? ORDER BY due_at ASC, id ASC`)
      .all(now) as TimerRow[]
  }

  markTimerDone(id: number, now: number): void {
    this.db.run(`UPDATE timers SET status = 'done', updated_at = ? WHERE id = ?`, [now, id])
  }

  advanceSchedule(id: number, nextDue: number, now: number): void {
    this.db.run(`UPDATE timers SET due_at = ?, updated_at = ? WHERE id = ?`, [nextDue, now, id])
  }

  listTimers(): TimerRow[] {
    return this.db.prepare("SELECT * FROM timers ORDER BY id ASC").all() as TimerRow[]
  }

  writeMemory(path: string, content: string, now: number): void {
    this.db
      .prepare(
        `INSERT INTO memory_files (path, content, updated_at) VALUES (?, ?, ?)
         ON CONFLICT(path) DO UPDATE SET content = excluded.content, updated_at = excluded.updated_at`,
      )
      .run(path, content, now)
  }

  readMemory(path: string): string | null {
    const row = this.db.prepare("SELECT content FROM memory_files WHERE path = ?").get(path) as
      | { content: string }
      | null
    return row?.content ?? null
  }

  listMemory(): MemoryRow[] {
    return this.db.prepare("SELECT * FROM memory_files ORDER BY path ASC").all() as MemoryRow[]
  }

  enqueueOutbox(dedupeKey: string, body: string, now: number): { created: boolean; row: OutboxRow } {
    const info = this.db
      .prepare(
        `INSERT OR IGNORE INTO outbox (dedupe_key, status, delivery_count, body, created_at, updated_at)
         VALUES (?, 'pending', 0, ?, ?, ?)`,
      )
      .run(dedupeKey, body, now, now)
    const row = this.outboxByKey(dedupeKey)
    if (!row) throw new Error(`outbox row missing for ${dedupeKey}`)
    return { created: info.changes === 1, row }
  }

  outboxByKey(dedupeKey: string): OutboxRow | null {
    return (
      (this.db.prepare("SELECT * FROM outbox WHERE dedupe_key = ?").get(dedupeKey) as OutboxRow | null) ??
      null
    )
  }

  listOutbox(): OutboxRow[] {
    return this.db.prepare("SELECT * FROM outbox ORDER BY id ASC").all() as OutboxRow[]
  }

  pendingOutbox(): OutboxRow[] {
    return this.db
      .prepare("SELECT * FROM outbox WHERE status = 'pending' ORDER BY id ASC")
      .all() as OutboxRow[]
  }

  priorDelivery(dedupeKey: string): DeliveryRow | null {
    return (
      (this.db
        .prepare("SELECT * FROM deliveries WHERE dedupe_key = ? ORDER BY id ASC LIMIT 1")
        .get(dedupeKey) as DeliveryRow | null) ?? null
    )
  }

  recordDelivery(dedupeKey: string, body: string, transport: string, now: number): void {
    this.db
      .prepare(
        `INSERT INTO deliveries (dedupe_key, body, transport, delivered_at) VALUES (?, ?, ?, ?)`,
      )
      .run(dedupeKey, body, transport, now)
    this.db.run(
      `UPDATE outbox SET status = 'delivered', delivery_count = delivery_count + 1, updated_at = ? WHERE dedupe_key = ?`,
      [now, dedupeKey],
    )
  }

  markOutboxDelivered(dedupeKey: string, now: number): void {
    this.db.run(
      `UPDATE outbox SET status = 'delivered', updated_at = ? WHERE dedupe_key = ?`,
      [now, dedupeKey],
    )
  }

  suppressOutbox(dedupeKey: string, now: number): void {
    this.db.run(
      `UPDATE outbox SET status = 'suppressed', updated_at = ? WHERE dedupe_key = ? AND status = 'pending'`,
      [now, dedupeKey],
    )
  }

  listDeliveries(): DeliveryRow[] {
    return this.db.prepare("SELECT * FROM deliveries ORDER BY id ASC").all() as DeliveryRow[]
  }

  addBeat(input: { beat: string; label: string; detail: string; mode: string; now: number }): void {
    this.db
      .prepare(
        `INSERT INTO timeline (beat, label, detail, mode, created_at) VALUES (?, ?, ?, ?, ?)`,
      )
      .run(input.beat, input.label, input.detail, input.mode, input.now)
  }

  hasBeat(beat: string): boolean {
    const row = this.db.prepare("SELECT id FROM timeline WHERE beat = ? LIMIT 1").get(beat) as
      | { id: number }
      | null
    return row != null
  }

  listTimeline(): TimelineRow[] {
    return this.db.prepare("SELECT * FROM timeline ORDER BY id ASC").all() as TimelineRow[]
  }

  lease(): LeaseRow {
    const row = this.db.prepare("SELECT * FROM worker_lease WHERE id = 1").get() as LeaseRow | null
    if (!row) throw new Error("worker lease missing")
    return row
  }

  acquireLease(workerId: string, now: number, ttlMs: number): boolean {
    const lease = this.lease()
    const heldByOther =
      lease.worker_id != null &&
      lease.worker_id !== workerId &&
      lease.state === "running" &&
      now - lease.heartbeat_at < ttlMs
    if (heldByOther) return false
    this.db.run(
      `UPDATE worker_lease SET worker_id = ?, state = 'running', heartbeat_at = ?, updated_at = ? WHERE id = 1`,
      [workerId, now, now],
    )
    return true
  }

  heartbeat(workerId: string, now: number): void {
    this.db.run(
      `UPDATE worker_lease SET heartbeat_at = ?, updated_at = ? WHERE id = 1 AND worker_id = ?`,
      [now, now, workerId],
    )
  }

  releaseAsleep(workerId: string, now: number): void {
    this.db.run(
      `UPDATE worker_lease SET state = 'asleep', heartbeat_at = ?, updated_at = ? WHERE id = 1 AND worker_id = ?`,
      [now, now, workerId],
    )
  }

  crashLease(now: number): void {
    const tx = this.db.transaction(() => {
      this.db.run(
        `UPDATE worker_lease SET worker_id = NULL, state = 'crashed', heartbeat_at = 0, updated_at = ? WHERE id = 1`,
        [now],
      )
      this.db.run(
        `UPDATE inbox SET worker_id = NULL, updated_at = ? WHERE status = 'in_flight'`,
        [now],
      )
    })
    tx()
  }

  setLeaseState(state: WorkerState, now: number): void {
    this.db.run(`UPDATE worker_lease SET state = ?, updated_at = ? WHERE id = 1`, [state, now])
  }

  nextSessionId(prefix: string): string {
    const current = Number(this.meta("session_seq") ?? "0") + 1
    this.setMeta("session_seq", String(current))
    return `${prefix}${current}`
  }

  insertSession(row: {
    id: string
    transcript: string
    status: SessionRow["status"]
    now: number
  }): void {
    this.db
      .prepare(
        `INSERT INTO sessions (id, transcript, status, deferred_tool, deferred_args, created_at, updated_at)
         VALUES (?, ?, ?, NULL, NULL, ?, ?)`,
      )
      .run(row.id, row.transcript, row.status, row.now, row.now)
  }

  session(id: string): SessionRow | null {
    return (this.db.prepare("SELECT * FROM sessions WHERE id = ?").get(id) as SessionRow | null) ?? null
  }

  updateSession(id: string, patch: { transcript?: string; status?: SessionRow["status"]; deferredTool?: string | null; deferredArgs?: string | null }, now: number): void {
    const current = this.session(id)
    if (!current) return
    this.db
      .prepare(
        `UPDATE sessions
         SET transcript = ?, status = ?, deferred_tool = ?, deferred_args = ?, updated_at = ?
         WHERE id = ?`,
      )
      .run(
        patch.transcript ?? current.transcript,
        patch.status ?? current.status,
        patch.deferredTool === undefined ? current.deferred_tool : patch.deferredTool,
        patch.deferredArgs === undefined ? current.deferred_args : patch.deferredArgs,
        now,
        id,
      )
  }

  waitingSession(): SessionRow | null {
    return (
      (this.db
        .prepare(`SELECT * FROM sessions WHERE status = 'waiting' ORDER BY updated_at DESC LIMIT 1`)
        .get() as SessionRow | null) ?? null
    )
  }
}
