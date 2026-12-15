import { expect, test } from "bun:test"
import { parseMeminfoGb, parseNvidiaSmi, usableVram } from "./parse"

test("nvidia-smi csv: MiB totals and used memory", () => {
  const gpus = parseNvidiaSmi("NVIDIA GeForce RTX 3060, 12288, 1536\n")
  expect(gpus).toEqual([
    { vendor: "nvidia", name: "NVIDIA GeForce RTX 3060", vramGb: 12, vramUsedGb: 1.5 },
  ])
  expect(parseNvidiaSmi("Name, [N/A]\n")).toEqual([])
  expect(parseNvidiaSmi(null)).toEqual([])
})

test("MemTotal and unusable small GPUs", () => {
  expect(parseMeminfoGb("MemTotal:       16384000 kB\nMemFree: 100 kB\n")).toBe(15.6)
  const cards = parseNvidiaSmi("Intel Graphics, 2048, 200\nNVIDIA GeForce RTX 3060, 12288, 100\n")
  expect(usableVram(cards).vramGb).toBe(12)
})
