import { useEffect, useState } from "react"
import type { Snapshot } from "@/store/types"
import { Badge } from "@/components/ui/badge"
import { Controls } from "@/ui/controls"
import { MemoryPane } from "@/ui/memory-pane"
import { modeTag } from "@/ui/format"
import { PermissionsPane } from "@/ui/permissions-pane"
import { Queues } from "@/ui/queues"
import { Timeline } from "@/ui/timeline"

const ARTICLE = "https://claude.com/resources/articles/building-always-on-agents"

export default function App() {
  const [snap, setSnap] = useState<Snapshot | null>(null)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    let stopped = false
    const apply = (next: Snapshot) => {
      if (!stopped) setSnap(next)
    }
    const pull = () => {
      fetch("/api/state")
        .then((response) => {
          if (!response.ok) throw new Error(`state ${response.status}`)
          return response.json() as Promise<Snapshot>
        })
        .then(apply)
        .catch((reason: unknown) => {
          if (!stopped) setError(reason instanceof Error ? reason.message : "API unreachable")
        })
    }
    pull()
    const poll = setInterval(pull, 700)
    const events = new EventSource("/api/events")
    events.onmessage = (event) => {
      try {
        apply(JSON.parse(event.data) as Snapshot)
        setError(null)
      } catch {
        setError("Could not read a timeline update")
      }
    }
    events.onerror = () => {
      if (!stopped) setError("Live updates paused — retrying")
    }
    return () => {
      stopped = true
      clearInterval(poll)
      events.close()
    }
  }, [])

  const tag = snap ? modeTag(snap.mode) : "MOCK"

  return (
    <div className="flex min-h-svh flex-col bg-background text-foreground lg:h-svh lg:overflow-hidden">
      <header className="border-b border-border bg-card/80 px-4 py-3 backdrop-blur-sm">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="max-w-3xl">
            <p className="font-mono text-[11px] tracking-[0.18em] text-muted-foreground uppercase">
              Single-user lab · custom build
            </p>
            <h1 className="font-serif text-2xl tracking-tight text-balance">Always-on agent lab</h1>
            <p className="mt-1 max-w-2xl text-sm text-muted-foreground text-pretty">
              An agent that is asleep most of the time. It wakes for a short run, checkpoints memory, and sleeps again.
              Five primitives around the ordinary loop: inbox, timers, memory, permissions, outbox.{" "}
              <a className="underline decoration-border underline-offset-2" href={ARTICLE}>
                Building always-on agents
              </a>{" "}
              by William Hu. Not Claude Managed Agents.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-1.5">
            <Badge className={snap?.mode === "live" ? "bg-emerald-800 text-white" : "bg-amber-700 text-white"}>
              {tag}
            </Badge>
            <Badge variant="outline">{tag} · {snap?.worker.state ?? "asleep"}</Badge>
            <Badge variant="secondary">{tag} · key {snap?.keyPresent ? "present" : "absent"}</Badge>
          </div>
        </div>
        <div
          className={`mt-3 rounded-md border px-3 py-1.5 font-mono text-xs ${
            snap?.mode === "live"
              ? "border-emerald-700/30 bg-emerald-50 text-emerald-950"
              : "border-amber-700/30 bg-amber-50 text-amber-950"
          }`}
        >
          {snap?.mode === "live"
            ? "LIVE — model replies and tool calls only. Side effects still go through the inbox, permissions, memory, and outbox."
            : "MOCK — scripted fixtures. No model call and no network. Not an Anthropic product or SDK."}
          {snap?.mode === "live" && snap.timeline.some((beat) => beat.mode === "mock")
            ? " Rows already on screen are the MOCK session. A new run is labeled LIVE."
            : ""}
        </div>
        {snap?.liveHelp ? (
          <p className="mt-2 rounded-md border border-border bg-muted px-3 py-2 text-sm">{snap.liveHelp}</p>
        ) : null}
        {error ? <p className="mt-2 text-xs text-destructive">{error}</p> : null}
        <Controls snap={snap} />
        <ol className="mt-3 flex flex-wrap gap-1.5">
          {(snap?.story ?? []).map((item) => (
            <li
              key={item.id}
              className={`shrink-0 rounded-full border px-2 py-1 font-mono text-[10px] ${
                item.done
                  ? "border-amber-800/40 bg-amber-100 text-amber-950"
                  : "border-border text-muted-foreground"
              }`}
            >
              {item.done ? "●" : "○"} {item.label}
            </li>
          ))}
        </ol>
      </header>
      <main className="grid min-h-0 flex-1 gap-3 p-3 lg:grid-cols-[minmax(0,1.2fr)_minmax(0,1fr)_minmax(17rem,0.85fr)]">
        <Timeline snap={snap} />
        <Queues snap={snap} />
        <div className="flex min-h-0 flex-col gap-3">
          <PermissionsPane snap={snap} />
          <MemoryPane snap={snap} />
        </div>
      </main>
    </div>
  )
}
