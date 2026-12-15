export type OsName = "linux" | "windows" | "macos"

export type DeviceMode = "gpu" | "unified" | "cpu"

/** uai/fit.py labels. The UI maps slow → tight and no → won't fit. */
export type FitLabel = "fits" | "slow" | "no"

export type Kind = "uncensored" | "original"

export type QuantFile = {
  sizeGb: number
  fileCount: number
}

export type SnapshotModel = {
  id: string
  name: string
  kind: Kind
  pair: string | null
  params: string | null
  ugi: number | null
  natint: number | null
  w10: number | null
  quants: Record<string, QuantFile>
  gguf: string | null
  vision: boolean
  platform: "computer"
  untested: boolean
}

/** Memory budget the fit rule reads. Mirrors the hardware dict fields fit.py uses. */
export type HwView = {
  mode: DeviceMode
  budgetGb: number
  vramGb: number
  ramGb: number
  freeDiskGb: number | null
}

export type KvCost = {
  bytesPerToken: number
  fixedBytes: number
  /**
   * True when bytesPerToken is uai/kv.py estimate(), not a GGUF header.
   * Live need_gb() only calls kv.gb_for when kv.is_known (a cached header).
   * This demo still computes the estimate and labels it.
   */
  estimated: boolean
  paramsBUsed: number
}

export type CtxChoice = {
  ctx: number
  /** budget − size − 1.5, set only for the unknown-KV table. */
  left: number | null
  rule: "missing" | "known-kv" | "left-table"
}
