import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import type { PickBoth } from "../rank/rank"
import { formatCtx, formatGb, verdictText } from "./format"

export function PickPanel({ both }: { both: PickBoth }) {
  return (
    <Card>
      <CardHeader>
        <CardTitle>uai pick in this snapshot</CardTitle>
      </CardHeader>
      <CardContent className="grid gap-4 md:grid-cols-2">
        <PickColumn title="Uncensored" result={both.uncensored} />
        <PickColumn title="Original" result={both.original} />
        {both.difference.length > 0 ? (
          <ul className="md:col-span-2 list-disc pl-5 text-sm text-muted-foreground">
            {both.difference.map((line) => (
              <li key={line}>{line}</li>
            ))}
          </ul>
        ) : null}
      </CardContent>
    </Card>
  )
}

function PickColumn({ title, result }: { title: string; result: PickBoth["uncensored"] }) {
  const pick = result.pick
  return (
    <div className="grid gap-1 text-sm">
      <h3 className="font-medium">{title}</h3>
      {pick ? (
        <p>
          {pick.model.name} · {pick.quant ?? "no quant"} · {pick.sizeGb == null ? "—" : `${formatGb(pick.sizeGb, 1)} GB`} ·{" "}
          {formatCtx(pick.numCtx)} estimated · {verdictText(pick.label)}
        </p>
      ) : (
        <p>No pick.</p>
      )}
      {result.backups.length > 0 ? (
        <p className="text-muted-foreground">
          Backups: {result.backups.map((entry) => entry.model.name).join(", ")}
        </p>
      ) : null}
      <ul className="list-disc pl-5 text-muted-foreground">
        {result.reasons.map((reason) => (
          <li key={reason}>{reason}</li>
        ))}
      </ul>
    </div>
  )
}
