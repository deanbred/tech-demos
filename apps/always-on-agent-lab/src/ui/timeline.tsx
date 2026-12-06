import { useEffect, useRef } from "react"
import type { Snapshot } from "@/store/types"
import { Badge } from "@/components/ui/badge"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { clock, modeTag } from "@/ui/format"

const TONE: Record<string, string> = {
  ack: "border-l-amber-700",
  dedupe: "border-l-amber-500",
  wake: "border-l-stone-800",
  batch: "border-l-stone-600",
  "memory-read": "border-l-stone-400",
  checkpoint: "border-l-amber-800",
  "timer-armed": "border-l-stone-500",
  "timer-fired": "border-l-amber-600",
  tool: "border-l-stone-700",
  deferred: "border-l-orange-700",
  approval: "border-l-emerald-800",
  outbox: "border-l-stone-800",
  delivered: "border-l-emerald-700",
  "send-nothing": "border-l-stone-400",
  crash: "border-l-red-700",
  restarting: "border-l-orange-600",
  "retry-deduped": "border-l-emerald-900",
  sleep: "border-l-stone-300",
  "kill-armed": "border-l-red-500",
}

export function Timeline({ snap }: { snap: Snapshot | null }) {
  const tag = modeTag(snap?.mode ?? "mock")
  const scroller = useRef<HTMLDivElement>(null)
  const count = snap?.timeline.length ?? 0

  useEffect(() => {
    const node = scroller.current
    if (!node) return
    node.scrollTop = node.scrollHeight
  }, [count])

  return (
    <Card className="min-h-80 lg:min-h-0 lg:h-full">
      <CardHeader className="pb-2">
        <div className="flex items-center justify-between gap-2">
          <CardTitle className="font-serif text-base">Sleep / wake timeline</CardTitle>
          <Badge variant="outline">{tag}</Badge>
        </div>
      </CardHeader>
      <CardContent className="min-h-0 flex-1">
        <div ref={scroller} className="h-72 overflow-y-auto pr-1 lg:h-[calc(100%-0.5rem)] lg:max-h-none">
          {count === 0 ? (
            <p className="font-mono text-xs text-muted-foreground">
              {tag} · asleep. Play the scripted session to watch a wake, a checkpoint, and a sleep.
            </p>
          ) : (
            <ol className="space-y-1.5">
              {snap?.timeline.map((beat) => (
                <li
                  key={beat.id}
                  className={`border-l-2 pl-2 ${TONE[beat.beat] ?? "border-l-border"}`}
                >
                  <div className="flex items-baseline justify-between gap-2">
                    <p className="font-mono text-[12px] leading-snug">{beat.label}</p>
                    <time className="shrink-0 font-mono text-[10px] text-muted-foreground">
                      {clock(beat.createdAt)}
                    </time>
                  </div>
                  <p className="font-mono text-[10px] text-muted-foreground">{beat.detail}</p>
                </li>
              ))}
            </ol>
          )}
        </div>
      </CardContent>
    </Card>
  )
}
