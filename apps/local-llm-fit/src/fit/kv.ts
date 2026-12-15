import { DEFAULT_PARAMS_B, EST_KB_PER_TOKEN_PER_B } from "./constants"
import type { KvCost } from "./types"

/**
 * uai/models.py _params. "9B" → 9, "8x7B" → 56, "35B · 3B active" → 35 (first number).
 * "9000000000" is not used here; snapshot params are strings like "9B".
 */
export function paramsBFromText(params: string | null | undefined): number | null {
  if (params == null || params.trim() === "") return null
  const text = params.toLowerCase()
  const product = text.match(/(\d+)\s*x\s*(\d+(?:\.\d+)?)\s*b/)
  if (product) return Number(product[1]) * Number(product[2])
  const single = text.match(/(\d+(?:\.\d+)?)\s*([bm])?/)
  if (!single) return null
  const num = Number(single[1])
  return single[2] === "m" ? num / 1000 : num
}

/**
 * uai/kv.py estimate. int(16 KB × params_b × 1024). Uses 8.0 B when the count is unknown.
 * This is an estimate on the high side, not a measured GGUF KV size.
 */
export function estimateKv(paramsB: number | null | undefined): KvCost {
  const paramsBUsed = paramsB && paramsB > 0 ? paramsB : DEFAULT_PARAMS_B
  const bytesPerToken = Math.trunc(EST_KB_PER_TOKEN_PER_B * paramsBUsed * 1024)
  return { bytesPerToken, fixedBytes: 0, estimated: true, paramsBUsed }
}

/** uai/kv.py gb_for. (bytes_per_token × num_ctx + fixed) / 1e9. */
export function kvGb(cost: Pick<KvCost, "bytesPerToken" | "fixedBytes">, numCtx: number): number {
  return (cost.bytesPerToken * numCtx + cost.fixedBytes) / 1e9
}
