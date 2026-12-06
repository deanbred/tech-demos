import type { Snapshot } from "@/store/types"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { modeTag } from "@/ui/format"

export function PermissionsPane({ snap }: { snap: Snapshot | null }) {
  const tag = modeTag(snap?.mode ?? "mock")
  const deferred = snap?.deferred

  return (
    <Card size="sm">
      <CardHeader className="pb-1">
        <div className="flex items-center justify-between gap-2">
          <CardTitle className="font-serif text-sm">Permissions</CardTitle>
          <Badge variant="outline">{tag}</Badge>
        </div>
      </CardHeader>
      <CardContent className="space-y-2">
        <p className="font-mono text-[11px]">
          <Badge variant="outline">{tag}</Badge> Proxy present · secret none
        </p>
        <p className="text-[11px] text-muted-foreground">{snap?.credentialProxy.note}</p>
        <ul className="space-y-1">
          {snap?.allowlist.map((tool) => (
            <li key={tool.name} className="flex items-center justify-between gap-2 font-mono text-[11px]">
              <span>{tool.name}</span>
              <Badge variant={tool.disposition === "allow" ? "secondary" : "outline"}>
                {tag} · {tool.disposition}
              </Badge>
            </li>
          ))}
        </ul>
        {deferred ? (
          <div className="rounded-md border border-amber-800/40 bg-amber-50 p-2">
            <p className="font-mono text-[11px] text-amber-950">
              <Badge className="bg-amber-700 text-white">{tag}</Badge> Waiting: {deferred.tool}
            </p>
            <p className="mt-1 font-mono text-[10px] text-amber-950/80">{deferred.args}</p>
            <div className="mt-2 flex gap-2">
              <Button
                size="sm"
                onClick={() =>
                  void fetch("/api/approvals", {
                    method: "POST",
                    headers: { "content-type": "application/json" },
                    body: JSON.stringify({ sessionId: deferred.sessionId, decision: "approve" }),
                  })
                }
              >
                Approve
              </Button>
              <Button
                size="sm"
                variant="outline"
                onClick={() =>
                  void fetch("/api/approvals", {
                    method: "POST",
                    headers: { "content-type": "application/json" },
                    body: JSON.stringify({ sessionId: deferred.sessionId, decision: "deny" }),
                  })
                }
              >
                Deny
              </Button>
            </div>
          </div>
        ) : (
          <p className="font-mono text-[11px] text-muted-foreground">{tag} · no deferred call</p>
        )}
      </CardContent>
    </Card>
  )
}
