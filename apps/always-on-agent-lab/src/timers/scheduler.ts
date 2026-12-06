import { acceptEvent } from "../inbox/accept.ts"
import type { Lab } from "../lab.ts"
import type { TimerRow } from "../store/types.ts"

/** Polls the timer table. A timer never starts a run; it only writes an inbox row. */
export class Scheduler {
  private timer: ReturnType<typeof setInterval> | null = null
  private lab: Lab

  constructor(lab: Lab) {
    this.lab = lab
  }

  start(intervalMs: number): void {
    this.stop()
    this.timer = setInterval(() => {
      this.tick(this.lab.now())
    }, intervalMs)
  }

  stop(): void {
    if (this.timer) clearInterval(this.timer)
    this.timer = null
  }

  tick(now: number): number {
    const due = this.lab.store.dueTimers(now)
    for (const timer of due) this.fire(timer, now)
    return due.length
  }

  private fire(timer: TimerRow, now: number): void {
    if (timer.category === "follow_up") {
      this.lab.store.markTimerDone(timer.id, now)
    } else {
      const step = timer.recurrence_ms && timer.recurrence_ms > 0 ? timer.recurrence_ms : 60_000
      let next = timer.due_at + step
      while (next <= now) next += step
      this.lab.store.advanceSchedule(timer.id, next, now)
    }
    let payload: { kind: "timer"; mock?: boolean; text: string; label: string; category: string; timerId: number }
    try {
      const stored = JSON.parse(timer.payload) as { text?: string; mock?: boolean }
      payload = {
        kind: "timer",
        mock: stored.mock,
        text: stored.text ?? timer.label,
        label: timer.label,
        category: timer.category,
        timerId: timer.id,
      }
    } catch {
      payload = {
        kind: "timer",
        text: timer.label,
        label: timer.label,
        category: timer.category,
        timerId: timer.id,
      }
    }
    acceptEvent(
      this.lab,
      {
        source: this.lab.mode === "mock" ? "mock-timer" : "timer",
        sourceEventId: `timer-${timer.id}-due-${timer.due_at}`,
        payload,
      },
      "timer",
    )
  }
}
