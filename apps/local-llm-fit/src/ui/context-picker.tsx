import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { CTX_STEPS } from "../fit/constants"
import { needGb, numCtxFor } from "../fit/evaluate"
import type { HwView, KvCost } from "../fit/types"
import { formatCtx, formatGb } from "./format"

type Props = {
  hw: HwView
  sizeGb: number | null
  quant: string | null
  kv: KvCost | null
}

export function ContextPicker({ hw, sizeGb, quant, kv }: Props) {
  const estimated = sizeGb != null && kv != null ? numCtxFor(hw.budgetGb, sizeGb, kv) : null
  const offline = sizeGb != null ? numCtxFor(hw.budgetGb, sizeGb, null) : null

  return (
    <Card>
      <CardHeader>
        <CardTitle>Context</CardTitle>
        <CardDescription>
          uai writes <code>PARAMETER num_ctx</code> from 8K to 64K. Ollama’s default is 4,096 tokens on GPUs under 24 GB.
        </CardDescription>
      </CardHeader>
      <CardContent className="grid gap-3 text-sm">
        {estimated && kv && sizeGb != null ? (
          <div>
            <p className="font-medium" data-testid="ctx-estimated">
              Chosen with estimated KV: {formatCtx(estimated.ctx)} ({estimated.ctx.toLocaleString()} tokens)
            </p>
            <p className="mt-1 text-muted-foreground">
              Estimated ({kv.paramsBUsed}B → {kv.bytesPerToken.toLocaleString()} bytes/token, uai’s 16 KB/token/B rule).
              Largest step whose {formatGb(sizeGb, 1)} GB weights + 1.0 GB buffers + estimated KV ≤ {formatGb(hw.budgetGb, 1)} GB.
            </p>
            <ul className="mt-2 grid gap-1">
              {CTX_STEPS.map((ctx) => {
                const need = needGb(sizeGb, kv, ctx)
                const fits = need <= hw.budgetGb + 1e-9
                const chosen = ctx === estimated.ctx
                return (
                  <li key={ctx} className="flex justify-between gap-3 tabular-nums">
                    <span>
                      {formatCtx(ctx)}
                      {chosen ? " · chosen" : ""}
                    </span>
                    <span>
                      {formatGb(need)} GB estimated {fits ? "fits" : "over budget"}
                    </span>
                  </li>
                )
              })}
            </ul>
          </div>
        ) : (
          <p>Select a model with a file size to compute context.</p>
        )}
        {offline && sizeGb != null ? (
          <p data-testid="ctx-offline">
            Live offline rule (KV unknown, <code>uai/fit.py num_ctx_for</code>): left = {formatGb(hw.budgetGb, 1)} −{" "}
            {formatGb(sizeGb, 1)} − 1.5 = {offline.left == null ? "—" : formatGb(offline.left)} GB → {formatCtx(offline.ctx)}.
            {quant ? ` For ${quant}.` : ""} Live uai uses this until a GGUF header is cached. The bars and the table use the
            estimate so the four context steps are visible. The estimate is not a measured KV size.
          </p>
        ) : null}
      </CardContent>
    </Card>
  )
}
