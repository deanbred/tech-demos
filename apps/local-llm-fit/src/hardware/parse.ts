import { pythonRound } from "../fit/round"

export type ParsedGpu = {
  vendor: "nvidia"
  name: string
  vramGb: number
  vramUsedGb: number | null
}

/**
 * uai/detect.py parse_nvidia_smi.
 * Lines of "name, total MiB[, used MiB]" from nvidia-smi csv,noheader,nounits.
 */
export function parseNvidiaSmi(text: string | null | undefined): ParsedGpu[] {
  const gpus: ParsedGpu[] = []
  for (const line of (text ?? "").split(/\r?\n/)) {
    if (!line.includes(",")) continue
    let parts = line.split(",").map((part) => part.trim())
    let used: number | null = null
    if (parts.length >= 3) {
      const rawUsed = parts[parts.length - 1] ?? ""
      parts = parts.slice(0, -1)
      const usedNum = Number(rawUsed)
      used = Number.isFinite(usedNum) ? pythonRound(usedNum / 1024, 2) : null
    }
    const mem = parts[parts.length - 1] ?? ""
    const name = parts.slice(0, -1).join(",").trim()
    const total = Number(mem)
    if (!Number.isFinite(total)) continue
    const gpu: ParsedGpu = {
      vendor: "nvidia",
      name,
      vramGb: pythonRound(total / 1024, 1),
      vramUsedGb: used,
    }
    gpus.push(gpu)
  }
  return gpus
}

/** uai/detect.py _ram_bytes on Linux: MemTotal kB → GiB, rounded to 0.1. */
export function parseMeminfoGb(text: string | null | undefined): number | null {
  const match = (text ?? "").match(/^MemTotal:\s+(\d+)\s*kB/m)
  if (!match?.[1]) return null
  const bytes = Number(match[1]) * 1024
  return pythonRound(bytes / 1024 ** 3, 1)
}

/**
 * Sum VRAM of GPUs that have at least 4 GB, keeping a single vendor (the one with the largest card).
 * uai/detect.py finish(): several GPUs of one vendor are added up; a GPU under 4 GB does not count.
 */
export function usableVram(gpus: ParsedGpu[]): { vramGb: number | null; vramUsedGb: number | null } {
  const usable = gpus.filter((gpu) => gpu.vramGb >= 4)
  if (usable.length === 0) {
    const anyUsed = gpus.some((gpu) => gpu.vramUsedGb != null)
    return { vramGb: null, vramUsedGb: anyUsed ? gpus.reduce((sum, gpu) => sum + (gpu.vramUsedGb ?? 0), 0) : null }
  }
  const top = usable.reduce((best, gpu) => (gpu.vramGb > best.vramGb ? gpu : best))
  const same = usable.filter((gpu) => gpu.vendor === top.vendor)
  const usedValues = same.map((gpu) => gpu.vramUsedGb).filter((value): value is number => value != null)
  return {
    vramGb: pythonRound(same.reduce((sum, gpu) => sum + gpu.vramGb, 0), 1),
    vramUsedGb: usedValues.length ? pythonRound(usedValues.reduce((sum, value) => sum + value, 0), 2) : null,
  }
}
