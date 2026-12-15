import {
  BASE_OVERHEAD_GB,
  CTX_STEPS,
  DISK_SPARE_GB,
  EPS,
  LADDER,
  MIN_CTX,
  OVERHEAD_GB,
  SLOW_RAM_SHARE,
} from "./constants"
import { kvGb } from "./kv"
import { formatTrimmed } from "./round"
import type { CtxChoice, FitLabel, HwView, KvCost, QuantFile, SnapshotModel } from "./types"

export type QuantChoice = {
  quant: string
  sizeGb: number
  fileCount: number
}

/**
 * uai/fit.py disk_ok. Unknown free disk does not block.
 * Free disk must be at least file size + 5 GB.
 */
export function diskOk(sizeGb: number, freeDiskGb: number | null): boolean {
  if (freeDiskGb == null) return true
  return freeDiskGb + EPS >= sizeGb + DISK_SPARE_GB
}

/**
 * uai/fit.py need_gb.
 * KV known (including this demo's labeled estimate): size + 1.0 + kv_gb(num_ctx).
 * KV unknown: size + 1.5. Live uai uses the unknown branch until a GGUF header is cached.
 */
export function needGb(sizeGb: number, kv: KvCost | null, numCtx = MIN_CTX): number {
  if (kv == null) return sizeGb + OVERHEAD_GB
  return sizeGb + BASE_OVERHEAD_GB + kvGb(kv, numCtx)
}

/**
 * uai/fit.py label_for. "slow" only in GPU mode, when need ≤ VRAM + 50% of RAM.
 */
export function labelFor(sizeGb: number | null, hw: HwView, kv: KvCost | null): FitLabel {
  if (sizeGb == null) return "no"
  if (!diskOk(sizeGb, hw.freeDiskGb)) return "no"
  const need = needGb(sizeGb, kv)
  if (need <= hw.budgetGb + EPS) return "fits"
  if (hw.mode === "gpu") {
    const limit = hw.vramGb + SLOW_RAM_SHARE * hw.ramGb
    if (need <= limit + EPS) return "slow"
  }
  return "no"
}

/** uai/fit.py _candidates. Ladder order, else the model's own quants, biggest first. */
export function candidates(quants: Record<string, QuantFile>): QuantChoice[] {
  const present = Object.entries(quants).filter(([, file]) => file && file.sizeGb > 0)
  const ladder = LADDER.flatMap((quant) => {
    const file = quants[quant]
    if (!file || file.sizeGb <= 0) return []
    return [{ quant, sizeGb: file.sizeGb, fileCount: file.fileCount }]
  })
  if (ladder.length > 0) return ladder
  return present
    .map(([quant, file]) => ({ quant, sizeGb: file.sizeGb, fileCount: file.fileCount }))
    .sort((a, b) => b.sizeGb - a.sizeGb || (a.quant < b.quant ? -1 : a.quant > b.quant ? 1 : 0))
}

export type BestQuant = {
  quant: string | null
  sizeGb: number | null
  fileCount: number
  label: FitLabel
}

/** uai/fit.py best_quant. First candidate that fits, else the first that is slow, else no. */
export function bestQuant(model: SnapshotModel, hw: HwView, kv: KvCost | null): BestQuant {
  const options = candidates(model.quants)
  for (const option of options) {
    if (labelFor(option.sizeGb, hw, kv) === "fits") {
      return { ...option, label: "fits" }
    }
  }
  for (const option of options) {
    if (labelFor(option.sizeGb, hw, kv) === "slow") {
      return { ...option, label: "slow" }
    }
  }
  return { quant: null, sizeGb: null, fileCount: 0, label: "no" }
}

/** uai/fit.py smallest. */
export function smallestQuant(model: SnapshotModel): QuantChoice | null {
  const sizes = Object.entries(model.quants)
    .filter(([, file]) => file && file.sizeGb > 0)
    .map(([quant, file]) => ({ quant, sizeGb: file.sizeGb, fileCount: file.fileCount }))
  if (sizes.length === 0) return null
  return sizes.reduce((min, item) => (item.sizeGb < min.sizeGb ? item : min))
}

/** uai/fit.py why_not. */
export function whyNot(model: SnapshotModel, hw: HwView, kv: KvCost | null): string {
  const small = smallestQuant(model)
  if (small == null) return "file size unknown"
  if (!diskOk(small.sizeGb, hw.freeDiskGb)) {
    const have = hw.freeDiskGb == null ? "?" : formatTrimmed(hw.freeDiskGb)
    return `needs ${formatTrimmed(small.sizeGb + DISK_SPARE_GB)} GB of free disk, you have ${have} GB`
  }
  const need = needGb(small.sizeGb, kv)
  return `needs about ${formatTrimmed(need)} GB of memory, your budget is ${formatTrimmed(hw.budgetGb)} GB`
}

/**
 * uai/fit.py num_ctx_for.
 * Known KV: largest of 64K, 32K, 16K, 8K whose size + 1 + kv(ctx) ≤ budget; else 8K.
 * Unknown KV: left = budget − size − 1.5, with steps at 1, 3 and 6 GB (epsilon, so exact bounds step up).
 */
export function numCtxFor(budgetGb: number | null, sizeGb: number | null, kv: KvCost | null): CtxChoice {
  if (budgetGb == null || sizeGb == null) return { ctx: MIN_CTX, left: null, rule: "missing" }
  if (kv != null) {
    for (const ctx of CTX_STEPS) {
      if (needGb(sizeGb, kv, ctx) <= budgetGb + EPS) return { ctx, left: null, rule: "known-kv" }
    }
    return { ctx: MIN_CTX, left: null, rule: "known-kv" }
  }
  const left = budgetGb - sizeGb - OVERHEAD_GB
  if (left < 1 - EPS) return { ctx: 8192, left, rule: "left-table" }
  if (left < 3 - EPS) return { ctx: 16384, left, rule: "left-table" }
  if (left < 6 - EPS) return { ctx: 32768, left, rule: "left-table" }
  return { ctx: 65536, left, rule: "left-table" }
}

export function verdictWord(label: FitLabel): "fits" | "tight" | "won't fit" {
  switch (label) {
    case "fits":
      return "fits"
    case "slow":
      return "tight"
    case "no":
      return "won't fit"
    default: {
      const neverLabel: never = label
      return neverLabel
    }
  }
}

/** VRAM + 50% of RAM. The GPU-only tight boundary. Null outside GPU mode. */
export function tightLimitGb(hw: HwView): number | null {
  if (hw.mode !== "gpu") return null
  return hw.vramGb + SLOW_RAM_SHARE * hw.ramGb
}
