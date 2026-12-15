import { existsSync } from "node:fs"
import { statfs } from "node:fs/promises"
import os from "node:os"
import path from "node:path"
import { pythonRound } from "../fit/round"
import type { OsName } from "../fit/types"
import { parseMeminfoGb, parseNvidiaSmi, usableVram } from "../hardware/parse"

export type HardwareProbe = {
  os: OsName
  ramGb: number | null
  vramGb: number | null
  vramUsedGb: number | null
  ollamaVramGb: number
  freeDiskGb: number | null
  notes: string[]
  probed: {
    nvidiaSmi: boolean
    meminfo: boolean
    disk: boolean
  }
}

function osName(): OsName {
  switch (process.platform) {
    case "darwin":
      return "macos"
    case "win32":
      return "windows"
    default:
      return "linux"
  }
}

async function runTimed(cmd: string[], timeoutMs: number): Promise<string | null> {
  try {
    const proc = Bun.spawn(cmd, { stdout: "pipe", stderr: "ignore", stdin: "ignore" })
    const timer = setTimeout(() => {
      proc.kill()
    }, timeoutMs)
    const code = await proc.exited
    clearTimeout(timer)
    if (code !== 0) return null
    return await new Response(proc.stdout).text()
  } catch {
    return null
  }
}

async function readFreeDiskGb(): Promise<number | null> {
  const env = process.env.OLLAMA_MODELS
  const start = env ? path.resolve(env) : path.join(os.homedir(), ".ollama", "models")
  let current = start
  for (let hop = 0; hop < 8; hop++) {
    if (existsSync(current)) {
      try {
        const stats = await statfs(current)
        const blocks = Number(stats.bavail)
        const blockSize = Number(stats.bsize)
        if (Number.isFinite(blocks) && Number.isFinite(blockSize) && blockSize > 0) {
          return pythonRound((blocks * blockSize) / 1024 ** 3, 1)
        }
      } catch {
        // Try the parent directory. Detection never raises.
      }
    }
    const parent = path.dirname(current)
    if (parent === current) break
    current = parent
  }
  return null
}

/** VRAM bytes held by models Ollama has loaded (GET /api/ps size_vram). 0 if Ollama is down. */
async function ollamaVramGb(): Promise<number> {
  try {
    const response = await fetch("http://127.0.0.1:11434/api/ps", { signal: AbortSignal.timeout(800) })
    if (!response.ok) return 0
    const body = (await response.json()) as { models?: Array<{ size_vram?: number }> }
    const bytes = (body.models ?? []).reduce((sum, model) => sum + (Number(model.size_vram) || 0), 0)
    return bytes / 1024 ** 3
  } catch {
    return 0
  }
}

/** uai/detect.py probes, each allowed to fail. Missing tools become nulls, not errors. */
export async function probeHardware(): Promise<HardwareProbe> {
  const notes: string[] = []
  let ramGb: number | null = null
  let meminfo = false
  try {
    const text = await Bun.file("/proc/meminfo").text()
    ramGb = parseMeminfoGb(text)
    meminfo = ramGb != null
    if (!meminfo) notes.push("MemTotal was not in /proc/meminfo.")
  } catch {
    notes.push("Could not read /proc/meminfo.")
  }

  const smi = await runTimed(
    ["nvidia-smi", "--query-gpu=name,memory.total,memory.used", "--format=csv,noheader,nounits"],
    3000,
  )
  const gpus = smi == null ? [] : parseNvidiaSmi(smi)
  if (smi == null) notes.push("nvidia-smi did not return GPU memory.")
  const usable = usableVram(gpus)
  const held = usable.vramGb != null && usable.vramUsedGb != null ? await ollamaVramGb() : 0

  const freeDiskGb = await readFreeDiskGb()
  if (freeDiskGb == null) notes.push("Free disk on the Ollama models folder could not be read.")

  return {
    os: osName(),
    ramGb,
    vramGb: usable.vramGb,
    vramUsedGb: usable.vramUsedGb,
    ollamaVramGb: held,
    freeDiskGb,
    notes,
    probed: { nvidiaSmi: smi != null, meminfo, disk: freeDiskGb != null },
  }
}
