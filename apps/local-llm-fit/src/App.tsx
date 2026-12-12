import { useMemo, useState } from "react"
import { budgetFor, type BudgetInput } from "./fit/budget"
import { SNAPSHOT_PROVENANCE, MODELS, modelById } from "./data/snapshot"
import { DEAN_PRESET } from "./hardware/presets"
import { pickBoth, rank } from "./rank/rank"
import { BudgetReadout } from "./ui/budget-readout"
import { ContextPicker } from "./ui/context-picker"
import { HardwarePanel, INITIAL_FORM, parseGb, type HwForm } from "./ui/hardware-panel"
import { OllamaPanel } from "./ui/ollama-panel"
import { PickPanel } from "./ui/pick-panel"
import { RankedTable } from "./ui/ranked-table"
import { StackedBar } from "./ui/stacked-bar"
import { estimateKv, paramsBFromText } from "./fit/kv"

const HERETIC_ID = "c-qwen3-5-9b-heretic-v2"

type Probe = {
  os: HwForm["os"]
  ramGb: number | null
  vramGb: number | null
  vramUsedGb: number | null
  freeDiskGb: number | null
  notes: string[]
  probed: { nvidiaSmi: boolean; meminfo: boolean; disk: boolean }
}

function activeSize(model: { quants: Record<string, { sizeGb: number }> }, quant: string | null, fallback: number | null): number | null {
  if (!quant) return fallback
  return model.quants[quant]?.sizeGb ?? fallback
}

function toInput(form: HwForm): BudgetInput {
  return {
    os: form.os,
    ramGb: parseGb(form.ram),
    vramGb: parseGb(form.vram),
    vramUsedGb: parseGb(form.vramUsed),
    freeDiskGb: parseGb(form.disk),
    appleSilicon: form.appleSilicon,
    modeOverride: form.modeOverride === "" ? null : form.modeOverride,
  }
}

export default function App() {
  const [form, setForm] = useState<HwForm>(INITIAL_FORM)
  const [selectedId, setSelectedId] = useState(HERETIC_ID)
  const [quant, setQuant] = useState<string | null>(null)
  const [showPairs, setShowPairs] = useState(true)
  const [detecting, setDetecting] = useState(false)
  const [detectNote, setDetectNote] = useState<string | null>(null)

  const budget = useMemo(() => budgetFor(toInput(form)), [form])
  const rows = useMemo(() => rank(MODELS, budget, "all", "estimate"), [budget])
  const picks = useMemo(() => pickBoth(MODELS, budget, "estimate"), [budget])
  const selected = rows.find((row) => row.model.id === selectedId) ?? rows[0]
  const selectedModel = selected?.model ?? modelById(HERETIC_ID)

  async function detect() {
    setDetecting(true)
    setDetectNote(null)
    try {
      const response = await fetch("/api/hardware")
      if (!response.ok) throw new Error("Hardware probe failed")
      const body = (await response.json()) as Probe
      const kept: string[] = []
      setForm((current) => {
        const next: HwForm = { ...current, os: body.os, presetId: null, sources: { ...current.sources, os: "detected" } }
        if (body.ramGb != null) {
          next.ram = String(body.ramGb)
          next.sources.ram = "detected"
        } else kept.push("RAM")
        if (body.vramGb != null) {
          next.vram = String(body.vramGb)
          next.sources.vram = "detected"
        } else kept.push("VRAM")
        if (body.vramUsedGb != null) {
          next.vramUsed = String(body.vramUsedGb)
          next.sources.vramUsed = "detected"
        }
        if (body.freeDiskGb != null) {
          next.disk = String(body.freeDiskGb)
          next.sources.disk = "detected"
        } else kept.push("free disk")
        return next
      })
      const missed = kept.length ? ` Not detected, so the current value stayed: ${kept.join(", ")}.` : ""
      const extra = body.notes.length ? ` ${body.notes.join(" ")}` : ""
      setDetectNote(`Detection finished.${missed}${extra}`)
    } catch {
      setDetectNote("Detection failed. The Bun server did not answer. Values were left as they are.")
    } finally {
      setDetecting(false)
    }
  }

  return (
    <main className="mx-auto grid max-w-7xl gap-4 px-4 py-6">
      <header className="grid gap-1">
        <p className="text-xs uppercase tracking-wide text-muted-foreground">Independent visual reimplementation</p>
        <h1 className="text-2xl font-medium">Local LLM fit</h1>
        <p className="max-w-3xl text-sm text-muted-foreground">
          How <a className="underline" href="https://github.com/51bodila/all-uncensored-ai">all-uncensored-ai (uai)</a> decides
          which local models fit. This page does not install Ollama, download models, or run uai. Scores and file sizes are
          from the snapshot at <span className="font-mono">{SNAPSHOT_PROVENANCE.commit.slice(0, 12)}</span>. KV figures are
          estimated.
        </p>
      </header>
      <div className="grid gap-4 lg:grid-cols-[minmax(0,1.2fr)_minmax(0,0.8fr)]">
        <HardwarePanel form={form} onChange={(next) => { setForm(next); setQuant(null) }} onDetect={() => void detect()} detecting={detecting} detectNote={detectNote} />
        <BudgetReadout budget={budget} simulated={form.presetId != null} />
      </div>
      {selectedModel ? (
        <StackedBar
          model={selectedModel}
          hw={budget}
          quant={quant ?? selected?.quant ?? null}
          onQuant={setQuant}
        />
      ) : null}
      {form.presetId === DEAN_PRESET.id ? (
        <p className="text-sm text-muted-foreground" data-testid="dean-note">
          Dean’s rig is simulated: 64 GB RAM, Linux, VRAM left blank, so the derived mode is CPU and the budget is 60% of RAM.
          Type a VRAM of 4 GB or more to switch to GPU mode.
        </p>
      ) : null}
      <RankedTable
        rows={rows}
        selectedId={selected?.model.id ?? HERETIC_ID}
        showPairs={showPairs}
        onShowPairs={setShowPairs}
        onSelect={(id) => {
          setSelectedId(id)
          setQuant(null)
        }}
      />
      {selectedModel ? (
        <ContextPicker
          hw={budget}
          sizeGb={activeSize(selectedModel, quant ?? selected?.quant ?? null, selected?.sizeGb ?? null)}
          quant={quant ?? selected?.quant ?? null}
          kv={estimateKv(paramsBFromText(selectedModel.params))}
        />
      ) : null}
      <PickPanel both={picks} />
      <OllamaPanel />
    </main>
  )
}
