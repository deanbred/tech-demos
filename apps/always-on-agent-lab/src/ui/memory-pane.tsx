import { useState } from "react"
import type { Snapshot } from "@/store/types"
import { Badge } from "@/components/ui/badge"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { ScrollArea } from "@/components/ui/scroll-area"
import { modeTag } from "@/ui/format"

export function MemoryPane({ snap }: { snap: Snapshot | null }) {
  const files = snap?.memory ?? []
  const [path, setPath] = useState<string>("instructions.md")
  const selected = files.find((file) => file.path === path) ?? files[0]
  const tag = modeTag(snap?.mode ?? "mock")

  return (
    <Card className="min-h-0 flex-1" size="sm">
      <CardHeader className="pb-1">
        <div className="flex items-center justify-between gap-2">
          <CardTitle className="font-serif text-sm">Memory</CardTitle>
          <Badge variant="outline">{tag}</Badge>
        </div>
      </CardHeader>
      <CardContent className="min-h-0">
        <div className="mb-2 flex flex-wrap gap-1">
          {files.map((file) => (
            <button
              key={file.path}
              type="button"
              onClick={() => setPath(file.path)}
              className={`rounded-md border px-1.5 py-0.5 font-mono text-[10px] ${
                selected?.path === file.path ? "border-foreground bg-foreground text-background" : "border-border"
              }`}
            >
              {file.path}
            </button>
          ))}
        </div>
        <ScrollArea className="h-40 rounded-md border border-border bg-muted/40">
          <pre className="p-2 font-mono text-[11px] whitespace-pre-wrap">
            {selected?.content ?? `${tag}\n\nNo files yet.`}
          </pre>
        </ScrollArea>
      </CardContent>
    </Card>
  )
}
