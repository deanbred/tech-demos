import { describe, expect, test } from "bun:test"
import { budgetFor } from "../fit/budget"
import { RTX_3060_PRESET } from "../hardware/presets"
import { MODELS, modelById } from "../data/snapshot"
import { estimateKv, kvGb } from "../fit/kv"
import { needGb, numCtxFor } from "../fit/evaluate"
import type { HwView, SnapshotModel } from "../fit/types"
import { groupByPair, isWeak, orderEntries, percentiles, pick, pickBoth, rank, type RankedModel } from "./rank"

function model(partial: Partial<SnapshotModel> & Pick<SnapshotModel, "id" | "name">): SnapshotModel {
  return {
    kind: "uncensored",
    pair: null,
    params: "8B",
    ugi: null,
    natint: null,
    w10: null,
    quants: { Q4_K_M: { sizeGb: 2, fileCount: 1 } },
    gguf: null,
    vision: false,
    platform: "computer",
    untested: false,
    ...partial,
  }
}

const roomy: HwView = { mode: "gpu", budgetGb: 20, vramGb: 12, ramGb: 32, freeDiskGb: 500 }

describe("percentiles and order", () => {
  test("ties share the average rank and a single value is 1", () => {
    const [low, low2, high] = percentiles([10, 10, 20])
    expect(low).toBeCloseTo(0.25, 10)
    expect(low2).toBeCloseTo(0.25, 10)
    expect(high).toBe(1)
    expect(percentiles([5])).toEqual([1])
    expect(percentiles([null, 3])[0]).toBeNull()
  })

  test("composite weighs UGI and NatInt equally, unscored last, label order fits then tight then won't fit", () => {
    const models = [
      model({ id: "fits", name: "Fits", ugi: 10, natint: 10, quants: { Q4_K_M: { sizeGb: 2, fileCount: 1 } } }),
      model({ id: "slow", name: "Slow", ugi: 90, natint: 90, quants: { Q4_K_M: { sizeGb: 14, fileCount: 1 } } }),
      model({ id: "no", name: "No", ugi: 80, natint: 80, quants: { Q4_K_M: { sizeGb: 40, fileCount: 1 } } }),
      model({ id: "bare", name: "Bare", ugi: null, natint: null, quants: { Q4_K_M: { sizeGb: 2, fileCount: 1 } } }),
    ]
    const hw: HwView = { mode: "gpu", budgetGb: 8, vramGb: 12, ramGb: 32, freeDiskGb: 500 }
    const rows = rank(models, hw, "uncensored", "offline")
    expect(rows.map((row) => row.model.id)).toEqual(["fits", "bare", "slow", "no"])
    expect(rows[0]?.label).toBe("fits")
    expect(rows[1]?.composite).toBeNull()
    expect(rows[2]?.label).toBe("slow")
    expect(rows[3]?.label).toBe("no")
    const only = rank([models[0]!], hw, "uncensored", "offline")
    expect(only[0]?.composite).toBe(1)
    expect(only[0]?.ugiPct).toBe(1)
    expect(only[0]?.natintPct).toBe(1)
  })

  test("a near tie promotes the vision model", () => {
    const plain = {
      model: model({ id: "plain", name: "Plain", vision: false }),
      paramsB: 8,
      quant: "Q4_K_M",
      sizeGb: 2,
      fileCount: 1,
      split: false,
      label: "fits" as const,
      composite: 0.5,
      ugiPct: 0.5,
      natintPct: 0.5,
      need8k: 3.5,
      numCtx: 8192,
      kv: null,
      whyNot: null,
    } satisfies RankedModel
    const vision: RankedModel = {
      ...plain,
      model: model({ id: "vision", name: "Vision", vision: true }),
      composite: 0.49,
    }
    expect(orderEntries([plain, vision]).map((row) => row.model.id)).toEqual(["vision", "plain"])
  })
})

describe("pick", () => {
  test("skips a weak NatInt model unless nothing else fits", () => {
    const models = [
      model({ id: "giant", name: "Giant", ugi: 90, natint: 100, quants: { Q4_K_M: { sizeGb: 40, fileCount: 1 } } }),
      model({ id: "weak", name: "Weak", ugi: 95, natint: 1 }),
      model({ id: "solid", name: "Solid", ugi: 10, natint: 30 }),
      model({ id: "other", name: "Other", ugi: 20, natint: 25 }),
      model({ id: "other2", name: "Other2", ugi: 30, natint: 20 }),
    ]
    const result = pick(models, roomy, "uncensored", "offline")
    expect(result.pick?.model.id).not.toBe("weak")
    expect(result.skipped).toContain("weak")
    expect(isWeak(rank(models, roomy, "uncensored", "offline").find((row) => row.model.id === "weak")!)).toBe(true)

    const onlyWeak = models.filter((item) => item.id === "weak" || item.id === "giant")
    const fallback = pick(onlyWeak, roomy, "uncensored", "offline")
    expect(fallback.pick?.model.id).toBe("weak")
    expect(fallback.skipped).toEqual([])
  })
})

describe("snapshot", () => {
  test("Qwen3.5-9B-heretic-v2 keeps the source scores and file size", () => {
    const heretic = modelById("c-qwen3-5-9b-heretic-v2")
    const original = modelById("c-orig-qwen3-5-9b")
    expect(heretic?.quants.Q4_K_M?.sizeGb).toBe(5.6)
    expect(heretic?.ugi).toBe(40.53)
    expect(heretic?.natint).toBe(24.2)
    expect(heretic?.pair).toBe("c-orig-qwen3-5-9b")
    expect(original?.quants.Q4_K_M?.sizeGb).toBe(5.7)
    expect(original?.ugi).toBe(15.08)
    expect(original?.natint).toBe(30.98)
    expect(MODELS.length).toBeGreaterThanOrEqual(30)
    expect(MODELS.length).toBeLessThanOrEqual(40)
  })

  test("RTX 3060 preset: estimated KV chooses 16K and the offline rule chooses 32K", () => {
    const hw = budgetFor(RTX_3060_PRESET.input)
    expect(hw.budgetGb).toBe(11)
    expect(hw.mode).toBe("gpu")
    const heretic = modelById("c-qwen3-5-9b-heretic-v2")!
    const kv = estimateKv(9)
    const size = 5.6
    expect(needGb(size, kv, 8192)).toBeLessThanOrEqual(11)
    expect(numCtxFor(hw.budgetGb, size, kv).ctx).toBe(16384)
    expect(numCtxFor(hw.budgetGb, size, null).ctx).toBe(32768)
    expect(kvGb(kv, 8192)).toBeGreaterThan(0)
    const rows = rank(MODELS, hw, "all", "estimate")
    const row = rows.find((item) => item.model.id === heretic.id)
    expect(row?.label).toBe("fits")
    expect(row?.quant).toBe("Q4_K_M")
    expect(row?.numCtx).toBe(16384)
    expect(row?.kv?.estimated).toBe(true)
    const labels = new Set(rows.map((item) => item.label))
    expect(labels.has("fits")).toBe(true)
    expect(labels.has("slow")).toBe(true)
    expect(labels.has("no")).toBe(true)
    const paired = groupByPair(rows)
    const hereticAt = paired.findIndex((item) => item.model.id === heretic.id)
    expect(paired[hereticAt - 1]?.model.id).toBe("c-orig-qwen3-5-9b")
  })

  test("pick_both returns one pick per kind", () => {
    const hw = budgetFor(RTX_3060_PRESET.input)
    const both = pickBoth(MODELS, hw, "estimate")
    expect(both.uncensored.pick).not.toBeNull()
    expect(both.original.pick).not.toBeNull()
    expect(both.uncensored.pick?.model.kind).toBe("uncensored")
    expect(both.original.pick?.model.kind).toBe("original")
  })
})
