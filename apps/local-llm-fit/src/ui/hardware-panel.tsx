import { Button } from "@/components/ui/button"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { DEAN_PRESET, PRESETS, RTX_3060_PRESET, type Preset } from "../hardware/presets"
import type { DeviceMode, OsName } from "../fit/types"

export type FieldSource = "simulated" | "typed" | "detected" | "blank"

export type HwForm = {
  os: OsName
  ram: string
  vram: string
  vramUsed: string
  disk: string
  appleSilicon: boolean
  modeOverride: "" | DeviceMode
  presetId: string | null
  sources: Record<"os" | "ram" | "vram" | "vramUsed" | "disk", FieldSource>
}

export function formFromPreset(preset: Preset): HwForm {
  const input = preset.input
  return {
    os: input.os,
    ram: input.ramGb == null ? "" : String(input.ramGb),
    vram: input.vramGb == null ? "" : String(input.vramGb),
    vramUsed: input.vramUsedGb == null ? "" : String(input.vramUsedGb),
    disk: input.freeDiskGb == null ? "" : String(input.freeDiskGb),
    appleSilicon: input.appleSilicon,
    modeOverride: input.modeOverride ?? "",
    presetId: preset.id,
    sources: {
      os: "simulated",
      ram: "simulated",
      vram: input.vramGb == null ? "blank" : "simulated",
      vramUsed: "blank",
      disk: input.freeDiskGb == null ? "blank" : "simulated",
    },
  }
}

export const INITIAL_FORM = formFromPreset(RTX_3060_PRESET)

export function parseGb(raw: string): number | null {
  if (raw.trim() === "") return null
  const value = Number(raw)
  if (!Number.isFinite(value) || value < 0) return null
  return value
}

function sourceLabel(source: FieldSource): string {
  switch (source) {
    case "simulated":
      return "simulated"
    case "typed":
      return "typed"
    case "detected":
      return "detected"
    case "blank":
      return "blank"
    default: {
      const neverSource: never = source
      return neverSource
    }
  }
}

type Props = {
  form: HwForm
  onChange: (form: HwForm) => void
  onDetect: () => void
  detecting: boolean
  detectNote: string | null
}

export function HardwarePanel({ form, onChange, onDetect, detecting, detectNote }: Props) {
  function applyPreset(preset: Preset) {
    onChange(formFromPreset(preset))
  }

  function edit(patch: Partial<HwForm>, field?: keyof HwForm["sources"]) {
    const sources = { ...form.sources }
    if (field) sources[field] = patch[field] === "" || patch[field] == null ? "blank" : "typed"
    onChange({ ...form, ...patch, presetId: null, sources })
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle>Hardware</CardTitle>
        <CardDescription>
          Presets are simulated. Detect reads this machine and leaves anything it cannot see blank.
        </CardDescription>
      </CardHeader>
      <CardContent className="grid gap-4">
        <div className="flex flex-wrap gap-2" role="group" aria-label="Simulated presets">
          {PRESETS.map((preset) => (
            <Button
              key={preset.id}
              type="button"
              variant={form.presetId === preset.id ? "default" : "outline"}
              aria-pressed={form.presetId === preset.id}
              data-testid={preset.id === DEAN_PRESET.id ? "preset-dean" : "preset-rtx3060"}
              onClick={() => applyPreset(preset)}
            >
              {preset.label}
              <span className="text-xs font-normal opacity-80">simulated</span>
            </Button>
          ))}
          <Button type="button" variant="outline" onClick={onDetect} disabled={detecting} data-testid="detect-machine">
            {detecting ? "Detecting…" : "Detect this machine"}
          </Button>
        </div>
        {detectNote ? (
          <p className="text-sm text-muted-foreground" role="status">
            {detectNote}
          </p>
        ) : null}
        <fieldset className="grid gap-3 sm:grid-cols-2">
          <legend className="sr-only">Machine memory</legend>
          <NumberField
            id="vram-gb"
            label="VRAM (GB)"
            value={form.vram}
            source={form.sources.vram}
            onChange={(vram) => edit({ vram }, "vram")}
          />
          <NumberField
            id="vram-used-gb"
            label="VRAM used by desktop (GB)"
            value={form.vramUsed}
            source={form.sources.vramUsed}
            onChange={(vramUsed) => edit({ vramUsed }, "vramUsed")}
          />
          <NumberField
            id="ram-gb"
            label="RAM (GB)"
            value={form.ram}
            source={form.sources.ram}
            onChange={(ram) => edit({ ram }, "ram")}
          />
          <NumberField
            id="disk-gb"
            label="Free disk (GB)"
            value={form.disk}
            source={form.sources.disk}
            onChange={(disk) => edit({ disk }, "disk")}
          />
          <div className="grid gap-1">
            <Label htmlFor="os">OS</Label>
            <select
              id="os"
              name="os"
              className="h-8 rounded-lg border border-input bg-background px-2 text-sm"
              value={form.os}
              onChange={(event) => {
                const os = event.target.value as OsName
                edit({ os, appleSilicon: os === "macos" ? form.appleSilicon : false }, "os")
              }}
            >
              <option value="linux">Linux</option>
              <option value="windows">Windows</option>
              <option value="macos">macOS</option>
            </select>
            <span className="text-xs text-muted-foreground">{sourceLabel(form.sources.os)}</span>
          </div>
          <div className="grid gap-1">
            <Label htmlFor="mode">Mode</Label>
            <select
              id="mode"
              name="mode"
              className="h-8 rounded-lg border border-input bg-background px-2 text-sm"
              value={form.modeOverride}
              onChange={(event) => edit({ modeOverride: event.target.value as HwForm["modeOverride"] })}
            >
              <option value="">Auto (derived)</option>
              <option value="gpu">GPU</option>
              <option value="unified">Unified</option>
              <option value="cpu">CPU</option>
            </select>
            <span className="text-xs text-muted-foreground">
              {form.modeOverride ? "typed override" : "derived like uai finish()"}
            </span>
          </div>
        </fieldset>
        <label className="flex items-center gap-2 text-sm" htmlFor="apple-silicon">
          <input
            id="apple-silicon"
            name="appleSilicon"
            type="checkbox"
            checked={form.appleSilicon}
            onChange={(event) => edit({ appleSilicon: event.target.checked })}
          />
          Apple Silicon (unified memory, 75% of RAM)
        </label>
      </CardContent>
    </Card>
  )
}

function NumberField({
  id,
  label,
  value,
  source,
  onChange,
}: {
  id: string
  label: string
  value: string
  source: FieldSource
  onChange: (value: string) => void
}) {
  return (
    <div className="grid gap-1">
      <div className="flex items-baseline justify-between gap-2">
        <Label htmlFor={id}>{label}</Label>
        <span className="text-xs text-muted-foreground">{sourceLabel(source)}</span>
      </div>
      <Input
        id={id}
        name={id}
        type="number"
        inputMode="decimal"
        min={0}
        step="0.1"
        value={value}
        autoComplete="off"
        onChange={(event) => onChange(event.target.value)}
      />
    </div>
  )
}

