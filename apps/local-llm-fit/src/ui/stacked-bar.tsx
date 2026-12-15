import { Button } from "@/components/ui/button"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { EPS } from "../fit/constants"
import { candidates, needGb, numCtxFor, tightLimitGb } from "../fit/evaluate"
import { estimateKv, paramsBFromText } from "../fit/kv"
import type { FitLabel, HwView, SnapshotModel } from "../fit/types"
import { formatCtx, formatGb, verdictText } from "./format"

const STEPS = [8192, 16384, 32768, 65536] as const

const COLORS = {
  weights: "oklch(0.55 0.13 255)",
  buffers: "oklch(0.58 0.12 305)",
  kv: "oklch(0.62 0.1 175)",
  headroom: "oklch(0.92 0.03 145)",
  overflow: "oklch(0.62 0.19 25)",
  budget: "oklch(0.2 0 0)",
  tight: "oklch(0.55 0.14 70)",
}

type Props = {
  model: SnapshotModel
  hw: HwView
  quant: string | null
  onQuant: (quant: string) => void
}

export function StackedBar({ model, hw, quant, onQuant }: Props) {
  const options = candidates(model.quants)
  const kv = estimateKv(paramsBFromText(model.params))
  const chosen = options.find((option) => option.quant === quant) ?? options[0]
  if (!chosen) {
    return (
      <Card>
        <CardHeader>
          <CardTitle>Memory bar</CardTitle>
          <CardDescription>{model.name} has no GGUF file sizes in the snapshot.</CardDescription>
        </CardHeader>
      </Card>
    )
  }
  const estimatedCtx = numCtxFor(hw.budgetGb, chosen.sizeGb, kv).ctx
  const offlineCtx = numCtxFor(hw.budgetGb, chosen.sizeGb, null).ctx
  const tight = tightLimitGb(hw)
  const needs = STEPS.map((ctx) => needGb(chosen.sizeGb, kv, ctx))
  const scale = Math.max(hw.budgetGb, tight ?? 0, ...needs, 1) * 1.04

  return (
    <Card data-testid="stacked-bar">
      <CardHeader>
        <CardTitle>Memory bar · {model.name}</CardTitle>
        <CardDescription>
          Weights, 1.0 GB compute buffers, and estimated KV at 8K / 16K / 32K / 64K, drawn against the budget.
          KV is estimated (uai’s 16 KB/token/B rule), not measured.
        </CardDescription>
      </CardHeader>
      <CardContent className="grid gap-4">
        <div className="flex flex-wrap gap-2" role="group" aria-label="Quant">
          {options.map((option) => {
            const active = option.quant === chosen.quant
            return (
              <Button
                key={option.quant}
                type="button"
                size="sm"
                variant={active ? "default" : "outline"}
                aria-pressed={active}
                onClick={() => onQuant(option.quant)}
              >
                {option.quant} · {formatGb(option.sizeGb, 1)} GB
                {option.fileCount > 1 ? " · split" : ""}
              </Button>
            )
          })}
        </div>
        <ul className="flex flex-wrap gap-x-4 gap-y-1 text-xs" aria-label="Bar legend">
          <Legend swatch={COLORS.weights} label="Weights" />
          <Legend swatch={COLORS.buffers} label="Compute buffers 1.0 GB" />
          <Legend swatch={COLORS.kv} label="KV cache, estimated" />
          <Legend swatch={COLORS.headroom} label="Headroom" />
          <Legend swatch={COLORS.overflow} label="Overflow past budget" />
          <Legend swatch={COLORS.budget} label="Budget" line />
          {tight != null ? <Legend swatch={COLORS.tight} label="Tight boundary" line /> : null}
        </ul>
        <div className="grid gap-3">
          {STEPS.map((ctx) => {
            const kvGb = (kv.bytesPerToken * ctx) / 1e9
            const need = needGb(chosen.sizeGb, kv, ctx)
            const headroom = Math.max(0, hw.budgetGb - need)
            const overflow = Math.max(0, need - hw.budgetGb)
            const stepLabel = verdictText(labelAt(need, hw.budgetGb, tight))
            const summary = `${formatCtx(ctx)}: ${formatGb(chosen.sizeGb)} GB weights + 1.0 GB buffers + ${formatGb(kvGb)} GB estimated KV = ${formatGb(need)} GB. ${stepLabel}.`
            return (
              <div key={ctx} className="grid gap-1">
                <div className="flex flex-wrap items-baseline justify-between gap-2 text-sm">
                  <span className="font-medium tabular-nums">
                    {formatCtx(ctx)}
                    {ctx === estimatedCtx ? " · chosen (estimated)" : ""}
                    {ctx === offlineCtx ? " · offline rule" : ""}
                  </span>
                  <span className="tabular-nums">
                    {formatGb(need)} GB estimated · {stepLabel}
                  </span>
                </div>
                <div className="relative h-8 rounded-md bg-muted" aria-hidden="true">
                  <Segment left={0} width={pct(chosen.sizeGb, scale)} color={COLORS.weights} />
                  <Segment left={pct(chosen.sizeGb, scale)} width={pct(1, scale)} color={COLORS.buffers} />
                  <Segment left={pct(chosen.sizeGb + 1, scale)} width={pct(kvGb, scale)} color={COLORS.kv} />
                  {headroom > 0 ? (
                    <Segment left={pct(need, scale)} width={pct(headroom, scale)} color={COLORS.headroom} />
                  ) : null}
                  {overflow > 0 ? (
                    <Segment left={pct(hw.budgetGb, scale)} width={pct(overflow, scale)} color={COLORS.overflow} />
                  ) : null}
                  <span
                    className="absolute inset-y-0 w-0.5"
                    style={{ left: `${pct(hw.budgetGb, scale)}%`, background: COLORS.budget }}
                  />
                  {tight != null ? (
                    <span
                      className="absolute inset-y-0 w-0.5 border-l-2 border-dashed"
                      style={{ left: `${pct(tight, scale)}%`, borderColor: COLORS.tight }}
                    />
                  ) : null}
                </div>
                <p className="sr-only">{summary}</p>
              </div>
            )
          })}
        </div>
        {chosen.fileCount > 1 ? (
          <p className="text-sm">Split GGUF: Ollama cannot download split files ({chosen.fileCount} files).</p>
        ) : null}
      </CardContent>
    </Card>
  )
}

function labelAt(need: number, budgetGb: number, tight: number | null): FitLabel {
  if (need <= budgetGb + EPS) return "fits"
  if (tight != null && need <= tight + EPS) return "slow"
  return "no"
}

function pct(gb: number, scale: number): number {
  return Math.max(0, (gb / scale) * 100)
}

function Segment({ left, width, color }: { left: number; width: number; color: string }) {
  if (width <= 0) return null
  return (
    <span
      className="absolute inset-y-0"
      style={{ left: `${left}%`, width: `${width}%`, background: color }}
    />
  )
}

function Legend({ swatch, label, line = false }: { swatch: string; label: string; line?: boolean }) {
  return (
    <li className="flex items-center gap-1.5">
      {line ? (
        <span className="inline-block h-3 w-0.5" style={{ background: swatch }} />
      ) : (
        <span className="inline-block size-3 rounded-sm" style={{ background: swatch }} />
      )}
      {label}
    </li>
  )
}
