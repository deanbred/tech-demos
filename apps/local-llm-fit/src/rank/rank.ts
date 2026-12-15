import { EPS, NEAR_TIE, WEAK_NATINT } from "../fit/constants"
import { bestQuant, needGb, numCtxFor, whyNot } from "../fit/evaluate"
import { estimateKv, paramsBFromText } from "../fit/kv"
import { formatTrimmed, pythonRound } from "../fit/round"
import type { FitLabel, HwView, Kind, KvCost, SnapshotModel } from "../fit/types"

export type KvMode = "estimate" | "offline"

export type RankedModel = {
  model: SnapshotModel
  paramsB: number | null
  quant: string | null
  sizeGb: number | null
  fileCount: number
  /** Chosen quant is a split GGUF (file_count > 1). Ollama cannot download split files. */
  split: boolean
  label: FitLabel
  composite: number | null
  ugiPct: number | null
  natintPct: number | null
  /** Memory at 8K for the chosen quant. Null when no quant was chosen. */
  need8k: number | null
  numCtx: number
  kv: KvCost | null
  whyNot: string | null
}

const LABEL_ORDER: FitLabel[] = ["fits", "slow", "no"]

/**
 * uai/fit.py _percentiles.
 * (below + (equal − 1) / 2) / (n − 1). A single scored value is 1. Missing scores stay null.
 */
export function percentiles(values: Array<number | null>): Array<number | null> {
  const scored = values.filter((value): value is number => value != null).sort((a, b) => a - b)
  const n = scored.length
  return values.map((value) => {
    if (value == null) return null
    if (n === 1) return 1
    const below = scored.filter((item) => item < value).length
    const equal = scored.filter((item) => item === value).length
    return (below + (equal - 1) / 2) / (n - 1)
  })
}

function cmpName(a: string, b: string): number {
  const left = a.toLowerCase()
  const right = b.toLowerCase()
  if (left < right) return -1
  if (left > right) return 1
  return 0
}

function byComposite(a: RankedModel, b: RankedModel): number {
  const composite = (b.composite ?? 0) - (a.composite ?? 0)
  if (composite !== 0) return composite
  const params = (b.paramsB ?? 0) - (a.paramsB ?? 0)
  if (params !== 0) return params
  return cmpName(a.model.name, b.model.name)
}

function byUnscored(a: RankedModel, b: RankedModel): number {
  const vision = (a.model.vision ? 0 : 1) - (b.model.vision ? 0 : 1)
  if (vision !== 0) return vision
  const params = (b.paramsB ?? 0) - (a.paramsB ?? 0)
  if (params !== 0) return params
  return cmpName(a.model.name, b.model.name)
}

/**
 * uai/fit.py _order.
 * Composite high to low, unscored last. A vision model within 0.02 below a non-vision model swaps up.
 */
export function orderEntries(entries: RankedModel[]): RankedModel[] {
  const scored = entries.filter((entry) => entry.composite != null).sort(byComposite)
  const unscored = entries.filter((entry) => entry.composite == null).sort(byUnscored)
  let changed = true
  while (changed) {
    changed = false
    for (let index = 0; index < scored.length - 1; index++) {
      const above = scored[index]
      const below = scored[index + 1]
      if (!above || !below) continue
      const gap = (above.composite ?? 0) - (below.composite ?? 0)
      if (below.model.vision && !above.model.vision && gap <= NEAR_TIE + EPS) {
        scored[index] = below
        scored[index + 1] = above
        changed = true
      }
    }
  }
  return [...scored, ...unscored]
}

function kvFor(model: SnapshotModel, mode: KvMode): KvCost | null {
  if (mode === "offline") return null
  return estimateKv(paramsBFromText(model.params))
}

function rankOne(model: SnapshotModel, hw: HwView, ugiPct: number | null, natintPct: number | null, mode: KvMode): RankedModel {
  const kv = kvFor(model, mode)
  const best = bestQuant(model, hw, kv)
  const composite =
    ugiPct == null && natintPct == null ? null : pythonRound(0.5 * (ugiPct ?? 0) + 0.5 * (natintPct ?? 0), 4)
  const need8k = best.sizeGb == null ? null : needGb(best.sizeGb, kv)
  const ctx = numCtxFor(hw.budgetGb, best.sizeGb, kv)
  return {
    model,
    paramsB: paramsBFromText(model.params),
    quant: best.quant,
    sizeGb: best.sizeGb,
    fileCount: best.fileCount,
    split: best.fileCount > 1,
    label: best.label,
    composite,
    ugiPct: ugiPct == null ? null : pythonRound(ugiPct, 4),
    natintPct: natintPct == null ? null : pythonRound(natintPct, 4),
    need8k,
    numCtx: ctx.ctx,
    kv,
    whyNot: best.label === "no" ? whyNot(model, hw, kv) : null,
  }
}

/**
 * uai/fit.py rank.
 * Fits, then slow, then no. Percentiles are within each kind. kind "all" keeps both kinds in one list.
 */
export function rank(models: SnapshotModel[], hw: HwView, kind: Kind | "all" = "all", mode: KvMode = "estimate"): RankedModel[] {
  const pool = models.filter((model) => model.platform === "computer" && (kind === "all" || model.kind === kind))
  const ugiPct: Array<number | null> = Array.from({ length: pool.length }, () => null)
  const natPct: Array<number | null> = Array.from({ length: pool.length }, () => null)
  const kinds: Kind[] = ["uncensored", "original"]
  for (const oneKind of kinds) {
    const indexes = pool.flatMap((model, index) => (model.kind === oneKind ? [index] : []))
    const ugi = percentiles(indexes.map((index) => pool[index]?.ugi ?? null))
    const nat = percentiles(indexes.map((index) => pool[index]?.natint ?? null))
    indexes.forEach((index, position) => {
      ugiPct[index] = ugi[position] ?? null
      natPct[index] = nat[position] ?? null
    })
  }
  const entries = pool.map((model, index) => rankOne(model, hw, ugiPct[index] ?? null, natPct[index] ?? null, mode))
  const ordered: RankedModel[] = []
  for (const label of LABEL_ORDER) {
    ordered.push(...orderEntries(entries.filter((entry) => entry.label === label)))
  }
  return ordered
}

/** uai/fit.py _weak. Uses the rounded NatInt percentile. */
export function isWeak(entry: RankedModel): boolean {
  return entry.natintPct != null && entry.natintPct < WEAK_NATINT - EPS
}

export type PickResult = {
  pick: RankedModel | null
  backups: RankedModel[]
  reasons: string[]
  skipped: string[]
}

function beats(pct: number | null): number {
  return Math.round((pct ?? 0) * 100)
}

/**
 * uai/fit.py pick.
 * Pool is fits, else slow. Scored models that are not weak, then weak, then unscored.
 * Weak models are skipped unless nothing stronger fits.
 */
export function pick(models: SnapshotModel[], hw: HwView, kind: Kind, mode: KvMode = "estimate"): PickResult {
  const entries = rank(models, hw, kind, mode)
  let pool = entries.filter((entry) => entry.label === "fits")
  let slowOnly = false
  if (pool.length === 0) {
    pool = entries.filter((entry) => entry.label === "slow")
    slowOnly = pool.length > 0
  }
  if (pool.length === 0) {
    const reasons = [
      entries.length === 0
        ? `The list has no ${kind} models yet.`
        : "Nothing in the list fits this computer.",
    ]
    const sizes = entries.flatMap((entry) => {
      const values = Object.values(entry.model.quants).map((file) => file.sizeGb).filter((size) => size > 0)
      return values.length ? [Math.min(...values)] : []
    })
    if (sizes.length > 0) {
      reasons.push(
        `The smallest model needs about ${formatTrimmed(Math.min(...sizes) + 1)} GB of memory, your budget is ${formatTrimmed(hw.budgetGb)} GB.`,
      )
    }
    return { pick: null, backups: [], reasons, skipped: [] }
  }

  const scored = pool.filter((entry) => entry.composite != null)
  const unscored = pool.filter((entry) => entry.composite == null)
  const strong = orderEntries(scored.filter((entry) => !isWeak(entry)))
  const weak = orderEntries(scored.filter((entry) => isWeak(entry)))
  const order = [...strong, ...weak, ...unscored]
  const top = order[0]
  if (!top) return { pick: null, backups: [], reasons: ["Nothing in the list fits this computer."], skipped: [] }
  const backups = order.slice(1, 3)
  const skipped = weak.filter((entry) => strong.includes(top) && (entry.composite ?? 0) > (top.composite ?? 0))
  return {
    pick: top,
    backups,
    reasons: pickReasons(top, hw, scored, skipped, slowOnly, mode),
    skipped: skipped.map((entry) => entry.model.id),
  }
}

function pickReasons(
  top: RankedModel,
  hw: HwView,
  scored: RankedModel[],
  skipped: RankedModel[],
  slowOnly: boolean,
  mode: KvMode,
): string[] {
  const reasons: string[] = []
  if (slowOnly) {
    reasons.push("Nothing fits fully in GPU memory, so this runs partly on the CPU (slower). uai calls this slow; this demo also says tight.")
  } else {
    reasons.push(`Strongest model in this list that fits the ${formatTrimmed(hw.budgetGb)} GB budget.`)
  }
  if (mode === "estimate") {
    reasons.push("Context and memory use an estimated KV cache (uai's 16 KB/token/B rule), not a measured GGUF header.")
  } else {
    reasons.push("KV cost is unknown, so memory is file size + 1.5 GB (uai/fit.py need_gb offline).")
  }
  if (top.composite != null) {
    const parts: string[] = []
    if (top.model.ugi != null) parts.push(`UGI ${formatTrimmed(top.model.ugi)} (beats ${beats(top.ugiPct)}% of this kind in the snapshot)`)
    if (top.model.natint != null) parts.push(`NatInt ${formatTrimmed(top.model.natint)} (beats ${beats(top.natintPct)}% on general smarts)`)
    if (parts.length) reasons.push(`Scores: ${parts.join(", ")}.`)
  } else {
    reasons.push("No leaderboard scores yet for the models that fit, so this is a best guess by size. Not scored yet.")
  }
  if (top.sizeGb != null && top.quant) {
    const need = needGb(top.sizeGb, top.kv, top.numCtx)
    reasons.push(
      `${top.quant} is ${formatTrimmed(top.sizeGb)} GB; with ${mode === "estimate" ? "estimated " : ""}chat memory for ${top.numCtx} tokens it needs about ${formatTrimmed(need)} GB of the ${formatTrimmed(hw.budgetGb)} GB budget.`,
    )
  }
  if (top.quant && top.quant !== "Q4_K_M") {
    reasons.push(`Uses the smaller ${top.quant} file so it fits; answers are a bit less sharp than Q4_K_M.`)
  }
  if (skipped.length > 0) {
    reasons.push(`Skipped ${skipped.slice(0, 3).map((entry) => entry.model.name).join(", ")}: higher composite but weak at reasoning (bottom 25% NatInt).`)
  }
  if (top.model.vision) {
    const rivals = scored.filter(
      (entry) =>
        !entry.model.vision &&
        entry !== top &&
        entry.composite != null &&
        top.composite != null &&
        entry.composite > top.composite &&
        entry.composite - top.composite <= NEAR_TIE + EPS &&
        !isWeak(entry),
    )
    const rival = rivals[0]
    if (rival) reasons.push(`Near tie with ${rival.model.name}: picked this one because it can also read images.`)
    else reasons.push("It can also read images.")
  }
  return reasons
}

export type PickBoth = {
  uncensored: PickResult
  original: PickResult
  difference: string[]
}

/** uai/fit.py pick_both and difference. Score lines use the snapshot's own UGI, NatInt and answers/10. */
export function pickBoth(models: SnapshotModel[], hw: HwView, mode: KvMode = "estimate"): PickBoth {
  const uncensored = pick(models, hw, "uncensored", mode)
  const original = pick(models, hw, "original", mode)
  return { uncensored, original, difference: scoreDifference(uncensored.pick, original.pick) }
}

function scoreDifference(uncensored: RankedModel | null, original: RankedModel | null): string[] {
  if (!uncensored || !original) return []
  const u = uncensored.model
  const o = original.model
  const lines: string[] = []
  if (u.w10 != null && o.w10 != null) {
    lines.push(`Hard questions answered: uncensored ${formatTrimmed(u.w10)} of 10, original ${formatTrimmed(o.w10)} of 10.`)
  }
  if (u.ugi != null && o.ugi != null) {
    if (u.ugi === o.ugi) lines.push(`Answers freely (UGI): both ${formatTrimmed(u.ugi)}.`)
    else {
      const better = u.ugi > o.ugi ? "uncensored" : "original"
      lines.push(`Answers freely (UGI): uncensored ${formatTrimmed(u.ugi)}, original ${formatTrimmed(o.ugi)}, so the ${better} one holds back less.`)
    }
  }
  if (u.natint != null && o.natint != null) {
    if (u.natint === o.natint) lines.push(`Knows and reasons (NatInt): both ${formatTrimmed(u.natint)}.`)
    else {
      const better = u.natint > o.natint ? "uncensored" : "original"
      lines.push(`Knows and reasons (NatInt): uncensored ${formatTrimmed(u.natint)}, original ${formatTrimmed(o.natint)}, so the ${better} one is a bit sharper.`)
    }
  }
  return lines
}

/** Place each uncensored build next to its original. Group order follows the first member in `rows`. */
export function groupByPair(rows: RankedModel[]): RankedModel[] {
  const byId = new Map(rows.map((row) => [row.model.id, row]))
  const groups = new Map<string, RankedModel[]>()
  const order: string[] = []
  for (const row of rows) {
    const pair = row.model.kind === "original" ? row.model.id : row.model.pair
    const key = pair && (row.model.kind === "original" || byId.has(pair)) ? pair : row.model.id
    if (!groups.has(key)) {
      groups.set(key, [])
      order.push(key)
    }
    groups.get(key)?.push(row)
  }
  const grouped: RankedModel[] = []
  for (const key of order) {
    const members = groups.get(key) ?? []
    members.sort((a, b) => {
      if (a.model.kind === b.model.kind) return 0
      return a.model.kind === "original" ? -1 : 1
    })
    grouped.push(...members)
  }
  return grouped
}
