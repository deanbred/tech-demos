import { describe, expect, test } from "bun:test"
import { budgetFor, desktopReserve } from "./budget"
import { EPS } from "./constants"
import { bestQuant, diskOk, labelFor, needGb, numCtxFor } from "./evaluate"
import { estimateKv, kvGb, paramsBFromText } from "./kv"
import type { HwView, SnapshotModel } from "./types"

function gpu(budgetGb: number, extra: Partial<HwView> = {}): HwView {
  return { mode: "gpu", budgetGb, vramGb: 12, ramGb: 32, freeDiskGb: 500, ...extra }
}

function model(quants: SnapshotModel["quants"], extra: Partial<SnapshotModel> = {}): SnapshotModel {
  return {
    id: "m",
    name: "M",
    kind: "uncensored",
    pair: null,
    params: "9B",
    ugi: 1,
    natint: 1,
    w10: 1,
    quants,
    gguf: null,
    vision: false,
    platform: "computer",
    untested: false,
    ...extra,
  }
}

const q = (sizeGb: number, fileCount = 1) => ({ sizeGb, fileCount })

describe("budget", () => {
  test("GPU mode subtracts the larger of the OS floor and measured desktop use", () => {
    const windows = budgetFor({
      os: "windows",
      ramGb: 32,
      vramGb: 12,
      vramUsedGb: null,
      freeDiskGb: 500,
      appleSilicon: false,
      modeOverride: null,
    })
    expect(windows.mode).toBe("gpu")
    expect(windows.reserveGb).toBe(1)
    expect(windows.budgetGb).toBe(11)

    const measured = budgetFor({
      os: "linux",
      ramGb: 32,
      vramGb: 12,
      vramUsedGb: 2,
      freeDiskGb: 500,
      appleSilicon: false,
      modeOverride: null,
    })
    expect(measured.reserveGb).toBe(2)
    expect(measured.budgetGb).toBe(10)

    expect(desktopReserve("linux", 0.1)).toBe(0.5)
    const floor = budgetFor({
      os: "linux",
      ramGb: 32,
      vramGb: 12,
      vramUsedGb: 0.1,
      freeDiskGb: 500,
      appleSilicon: false,
      modeOverride: null,
    })
    expect(floor.reserveGb).toBe(0.5)
    expect(floor.budgetGb).toBe(11.5)
  })

  test("Apple unified memory is 75% of RAM", () => {
    for (const [ram, budget] of [
      [16, 12],
      [32, 24],
      [64, 48],
    ] as const) {
      const result = budgetFor({
        os: "macos",
        ramGb: ram,
        vramGb: 12,
        vramUsedGb: null,
        freeDiskGb: 500,
        appleSilicon: true,
        modeOverride: null,
      })
      expect(result.mode).toBe("unified")
      expect(result.budgetGb).toBe(budget)
    }
  })

  test("CPU mode is 60% of RAM, including a GPU under 4 GB", () => {
    const cpu = budgetFor({
      os: "linux",
      ramGb: 64,
      vramGb: null,
      vramUsedGb: null,
      freeDiskGb: null,
      appleSilicon: false,
      modeOverride: null,
    })
    expect(cpu.mode).toBe("cpu")
    expect(cpu.budgetGb).toBe(38.4)

    const small = budgetFor({
      os: "linux",
      ramGb: 16,
      vramGb: 2,
      vramUsedGb: null,
      freeDiskGb: 100,
      appleSilicon: false,
      modeOverride: null,
    })
    expect(small.mode).toBe("cpu")
    expect(small.budgetGb).toBe(9.6)
    expect(small.rule).toContain("under 4")
  })
})

describe("need and disk", () => {
  test("weights + 1.5 GB when KV is unknown; weights + 1.0 + KV(8K) when known", () => {
    expect(needGb(5.6, null)).toBeCloseTo(7.1, 10)
    const kv = estimateKv(9)
    expect(kv.estimated).toBe(true)
    expect(kv.bytesPerToken).toBe(Math.trunc(16 * 9 * 1024))
    expect(needGb(5.6, kv, 8192)).toBeCloseTo(5.6 + 1 + kvGb(kv, 8192), 10)
  })

  test("free disk below size + 5 blocks; unknown disk does not", () => {
    expect(diskOk(5.6, 10)).toBe(false)
    expect(diskOk(5.6, 10.6)).toBe(true)
    expect(diskOk(5.6, null)).toBe(true)
    expect(labelFor(5.6, gpu(20, { freeDiskGb: 10 }), null)).toBe("no")
    expect(labelFor(5.6, gpu(20, { freeDiskGb: null }), null)).toBe("fits")
  })
})

describe("labels", () => {
  test("fits, tight only in GPU mode, otherwise won't fit", () => {
    const kv = null
    expect(labelFor(5, gpu(10), kv)).toBe("fits")
    const tightHw = gpu(10, { vramGb: 12, ramGb: 8 })
    expect(labelFor(12, tightHw, kv)).toBe("slow")
    expect(labelFor(30, tightHw, kv)).toBe("no")
    expect(labelFor(12, { mode: "cpu", budgetGb: 10, vramGb: 0, ramGb: 32, freeDiskGb: 500 }, kv)).toBe("no")
    expect(labelFor(12, { mode: "unified", budgetGb: 10, vramGb: 0, ramGb: 32, freeDiskGb: 500 }, kv)).toBe("no")
    expect(labelFor(null, gpu(100), kv)).toBe("no")
  })
})

describe("best quant", () => {
  test("ladder order, then the first slow quant, else own quants biggest first", () => {
    const hw = gpu(12, { vramGb: 12, ramGb: 32 })
    const ladder = model({
      Q4_K_M: q(20),
      Q3_K_M: q(18),
      Q2_K: q(6),
    })
    expect(bestQuant(ladder, hw, null)).toMatchObject({ quant: "Q2_K", label: "fits" })

    const slow = model({ Q4_K_M: q(20), Q3_K_M: q(16), Q2_K: q(14) })
    expect(bestQuant(slow, hw, null)).toMatchObject({ quant: "Q4_K_M", label: "slow" })

    const own = model({ Q8_0: q(10), Q6_K: q(6) })
    expect(bestQuant(own, gpu(8), null)).toMatchObject({ quant: "Q6_K", label: "fits" })
    expect(bestQuant(own, gpu(4, { vramGb: 12, ramGb: 32 }), null)).toMatchObject({ quant: "Q8_0", label: "slow" })
  })
})

describe("context", () => {
  test("unknown KV boundaries use epsilon so 1, 3 and 6 GB step up", () => {
    const size = 5
    const at = (left: number) => numCtxFor(size + 1.5 + left, size, null)
    expect(at(1 - 1e-4).ctx).toBe(8192)
    expect(at(1).ctx).toBe(16384)
    expect(at(3 - 1e-4).ctx).toBe(16384)
    expect(at(3).ctx).toBe(32768)
    expect(at(6 - 1e-4).ctx).toBe(32768)
    expect(at(6).ctx).toBe(65536)
    expect(at(1).left).toBeCloseTo(1, 10)
    expect(numCtxFor(null, size, null).ctx).toBe(8192)
  })

  test("known KV takes the largest step that fits, else 8K", () => {
    const kv = { bytesPerToken: 100_000, fixedBytes: 0, estimated: false, paramsBUsed: 1 }
    const size = 5
    const budget = 5 + 1 + kvGb(kv, 16384)
    expect(numCtxFor(budget, size, kv).ctx).toBe(16384)
    expect(numCtxFor(budget + 0.01, size, kv).ctx).toBe(16384)
    const for32 = 5 + 1 + kvGb(kv, 32768)
    expect(numCtxFor(for32, size, kv).ctx).toBe(32768)
    expect(numCtxFor(4, size, kv).ctx).toBe(8192)
    expect(needGb(size, kv, 8192) > 4).toBe(true)
  })
})

describe("params", () => {
  test("parses the first billion count, including MoE labels", () => {
    expect(paramsBFromText("9B")).toBe(9)
    expect(paramsBFromText("35B · 3B active")).toBe(35)
    expect(paramsBFromText("8x7B")).toBe(56)
    expect(paramsBFromText(null)).toBe(null)
  })
})

test("epsilon matches uai", () => {
  expect(EPS).toBe(1e-9)
})
