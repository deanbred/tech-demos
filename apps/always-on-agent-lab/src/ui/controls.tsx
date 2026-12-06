import { useState } from "react"
import type { Snapshot } from "@/store/types"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"

async function post(path: string, body?: unknown): Promise<void> {
  await fetch(path, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: body === undefined ? "{}" : JSON.stringify(body),
  })
}

export function Controls({ snap }: { snap: Snapshot | null }) {
  const [message, setMessage] = useState("MOCK: console note")
  const mock = (snap?.mode ?? "mock") === "mock"

  return (
    <div className="mt-3 flex flex-wrap items-center gap-2">
      <Button size="sm" disabled={snap?.playing} onClick={() => void post("/api/play")}>
        {snap?.playing ? "Playing script…" : "Play scripted session"}
      </Button>
      <Button
        size="sm"
        variant="outline"
        onClick={() =>
          void post("/api/webhooks", {
            source: mock ? "mock-webhook" : "webhook",
            sourceEventId: `${mock ? "mock-manual" : "manual"}-${crypto.randomUUID()}`,
            payload: {
              kind: "webhook",
              mock,
              text: mock ? "MOCK injected webhook" : "Injected webhook",
            },
          })
        }
      >
        Inject webhook
      </Button>
      <Input
        value={message}
        onChange={(event) => setMessage(event.target.value)}
        className="h-7 w-44 font-mono text-xs"
        aria-label="User message"
      />
      <Button size="sm" variant="outline" onClick={() => void post("/api/messages", { text: message })}>
        Inject user message
      </Button>
      <Button size="sm" variant="outline" onClick={() => void post("/api/timers/follow-up", {})}>
        Arm follow-up timer
      </Button>
      <Button size="sm" variant="destructive" onClick={() => void post("/api/kill")}>
        Kill worker
      </Button>
      <Button size="sm" variant="ghost" onClick={() => void post("/api/reset")}>
        Reset lab
      </Button>
      <Button
        size="sm"
        variant="secondary"
        onClick={() => void post("/api/mode", { mode: mock ? "live" : "mock" })}
      >
        {mock ? "Switch to Live" : "Switch to Mock"}
      </Button>
    </div>
  )
}
