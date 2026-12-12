import {
  CPU_SHARE,
  DESKTOP_RESERVE_GB,
  MIN_GPU_GB,
  UNIFIED_SHARE,
} from "./constants"
import { pythonRound } from "./round"
import type { DeviceMode, HwView, OsName } from "./types"

export type BudgetInput = {
  os: OsName
  ramGb: number | null
  vramGb: number | null
  /** VRAM other programs are using, GB. Null means not measured. */
  vramUsedGb: number | null
  /** VRAM held by models Ollama has loaded. Subtracted from measured use. uai/detect.py desktop_reserve. */
  ollamaVramGb?: number
  freeDiskGb: number | null
  appleSilicon: boolean
  /** When set, replaces the mode uai/detect.py finish() would derive. */
  modeOverride: DeviceMode | null
}

export type BudgetResult = HwView & {
  reserveGb: number
  rule: string
  derivedMode: DeviceMode
}

function floorFor(os: OsName): number {
  switch (os) {
    case "windows":
      return DESKTOP_RESERVE_GB.windows
    case "linux":
      return DESKTOP_RESERVE_GB.linux
    case "macos":
      return 0
    default: {
      const neverOs: never = os
      return neverOs
    }
  }
}

/**
 * uai/detect.py desktop_reserve.
 * GB of VRAM other programs hold (measured, minus Ollama's own models), at least the OS floor.
 */
export function desktopReserve(os: OsName, vramUsedGb: number | null, ollamaVramGb = 0): number {
  const floor = floorFor(os)
  const measured = vramUsedGb == null ? 0 : Math.max(0, vramUsedGb - ollamaVramGb)
  return pythonRound(Math.max(floor, measured), 1)
}

/**
 * uai/detect.py finish(): Apple Silicon → unified; a discrete GPU of at least 4 GB → gpu; otherwise cpu.
 * An explicit modeOverride replaces that derivation.
 */
export function deriveMode(input: Pick<BudgetInput, "appleSilicon" | "vramGb" | "modeOverride">): DeviceMode {
  if (input.modeOverride) return input.modeOverride
  if (input.appleSilicon) return "unified"
  if ((input.vramGb ?? 0) >= MIN_GPU_GB) return "gpu"
  return "cpu"
}

/** uai/detect.py finish() budget arithmetic. */
export function budgetFor(input: BudgetInput): BudgetResult {
  const derivedMode = deriveMode(input)
  const ram = input.ramGb ?? 0
  const vram = input.vramGb ?? 0
  const freeDiskGb = input.freeDiskGb

  if (derivedMode === "unified") {
    const budgetGb = pythonRound(ram * UNIFIED_SHARE, 1)
    return {
      mode: "unified",
      budgetGb,
      vramGb: 0,
      ramGb: ram,
      freeDiskGb,
      reserveGb: 0,
      derivedMode,
      rule: `Unified: ${trim(ram)} GB × 75% of RAM = ${trim(budgetGb)} GB`,
    }
  }

  if (derivedMode === "cpu") {
    const budgetGb = pythonRound(ram * CPU_SHARE, 1)
    const smallGpu = input.modeOverride == null && vram > 0 && vram < MIN_GPU_GB
    const lead = smallGpu ? `GPU under ${MIN_GPU_GB} GB counts as CPU` : "CPU"
    return {
      mode: "cpu",
      budgetGb,
      vramGb: 0,
      ramGb: ram,
      freeDiskGb,
      reserveGb: 0,
      derivedMode,
      rule: `${lead}: ${trim(ram)} GB × 60% of RAM = ${trim(budgetGb)} GB`,
    }
  }

  const reserveGb = desktopReserve(input.os, input.vramUsedGb, input.ollamaVramGb ?? 0)
  const budgetGb = pythonRound(Math.max(0, vram - reserveGb), 1)
  const floor = floorFor(input.os)
  const measured = input.vramUsedGb
  let reserveNote = "desktop reserve"
  if (measured != null && pythonRound(Math.max(0, measured - (input.ollamaVramGb ?? 0)), 1) > floor) {
    reserveNote = "desktop reserve (measured use)"
  } else if (floor > 0) {
    const osLabel = input.os === "windows" ? "Windows" : "Linux"
    reserveNote = `desktop reserve (${osLabel} floor)`
  }
  return {
    mode: "gpu",
    budgetGb,
    vramGb: pythonRound(vram, 1),
    ramGb: ram,
    freeDiskGb,
    reserveGb,
    derivedMode,
    rule: `GPU: ${trim(vram)} − ${trim(reserveGb)} GB ${reserveNote} = ${trim(budgetGb)} GB`,
  }
}

function trim(value: number): string {
  return pythonRound(value, 1).toFixed(1).replace(/\.0$/, "")
}
