import type { ReactNode } from "react"
import type { Snapshot } from "@/store/types"
import { Badge } from "@/components/ui/badge"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { clock, modeTag } from "@/ui/format"

export function Queues({ snap }: { snap: Snapshot | null }) {
  const tag = modeTag(snap?.mode ?? "mock")
  return (
    <div className="flex min-h-0 flex-col gap-3">
      <QueueCard title="Inbox" tag={tag} bodyClass="max-h-36 overflow-y-auto">
        {(snap?.inbox.length ?? 0) === 0 ? (
          <Empty tag={tag} text="No events yet." />
        ) : (
          <ul className="space-y-1.5">
            {snap?.inbox.map((row) => (
              <li key={row.id} className="rounded-md border border-border px-2 py-1.5">
                <div className="flex flex-wrap items-center gap-1">
                  <Badge variant="outline">{tag}</Badge>
                  <Badge variant="secondary">{row.status}</Badge>
                  <span className="font-mono text-[10px] text-muted-foreground">
                    {row.source} / {row.sourceEventId}
                  </span>
                </div>
                <p className="mt-1 font-mono text-[11px]">{row.text}</p>
              </li>
            ))}
          </ul>
        )}
      </QueueCard>
      <QueueCard title="Timers" tag={tag} bodyClass="max-h-24 overflow-y-auto">
        {(snap?.timers.length ?? 0) === 0 ? (
          <Empty tag={tag} text="No follow-ups or schedules." />
        ) : (
          <ul className="space-y-1.5">
            {snap?.timers.map((row) => (
              <li key={row.id} className="rounded-md border border-border px-2 py-1.5">
                <div className="flex flex-wrap items-center gap-1">
                  <Badge variant="outline">{tag}</Badge>
                  <Badge variant="secondary">{row.category === "follow_up" ? "follow-up" : "schedule"}</Badge>
                  <Badge variant="secondary">{row.status}</Badge>
                </div>
                <p className="mt-1 font-mono text-[11px]">{row.label}</p>
                <p className="font-mono text-[10px] text-muted-foreground">
                  due {clock(row.dueAt)}
                  {row.recurrenceMs ? ` · every ${row.recurrenceMs} ms` : ""}
                </p>
              </li>
            ))}
          </ul>
        )}
      </QueueCard>
      <QueueCard title="Outbox" tag={tag} bodyClass="max-h-64 overflow-y-auto">
        {(snap?.outbox.length ?? 0) === 0 ? (
          <Empty tag={tag} text="Nothing queued for delivery." />
        ) : (
          <ul className="space-y-1.5">
            {snap?.outbox.map((row) => (
              <li key={row.id} className="rounded-md border border-border px-2 py-1.5">
                <div className="flex flex-wrap items-center gap-1">
                  <Badge variant="outline">{tag}</Badge>
                  <Badge variant="secondary">{row.status}</Badge>
                  <span className="font-mono text-[10px]">delivery count {row.deliveryCount}</span>
                </div>
                <p className="mt-1 font-mono text-[10px] text-muted-foreground">{row.dedupeKey}</p>
                <p className="font-mono text-[11px]">{row.body}</p>
              </li>
            ))}
          </ul>
        )}
        {(snap?.deliveries.length ?? 0) > 0 ? (
          <div className="mt-2 border-t border-border pt-2">
            <p className="mb-1 font-mono text-[10px] tracking-wide text-muted-foreground uppercase">
              {tag} transport log
            </p>
            <ul className="space-y-1">
              {snap?.deliveries.map((row) => (
                <li key={row.id} className="font-mono text-[10px]">
                  <Badge variant="outline">{row.transport}</Badge> {row.dedupeKey}
                </li>
              ))}
            </ul>
          </div>
        ) : null}
      </QueueCard>
    </div>
  )
}

function QueueCard({
  title,
  tag,
  children,
  bodyClass,
}: {
  title: string
  tag: string
  children: ReactNode
  bodyClass: string
}) {
  return (
    <Card className="min-h-0" size="sm">
      <CardHeader className="pb-1">
        <div className="flex items-center justify-between">
          <CardTitle className="font-serif text-sm">{title}</CardTitle>
          <Badge variant="outline">{tag}</Badge>
        </div>
      </CardHeader>
      <CardContent className={bodyClass}>{children}</CardContent>
    </Card>
  )
}

function Empty({ tag, text }: { tag: string; text: string }) {
  return (
    <p className="font-mono text-[11px] text-muted-foreground">
      <Badge variant="outline">{tag}</Badge> {text}
    </p>
  )
}
