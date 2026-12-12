import raw from "./models-snapshot.json" with { type: "json" }
import type { Kind, SnapshotModel } from "../fit/types"

export const SNAPSHOT_PROVENANCE = raw.provenance

function asKind(value: string): Kind {
  if (value === "uncensored" || value === "original") return value
  throw new Error(`snapshot kind ${value} is not uncensored or original`)
}

export const MODELS: SnapshotModel[] = raw.models.map((model) => ({
  id: model.id,
  name: model.name,
  kind: asKind(model.kind),
  pair: model.pair,
  params: model.params,
  ugi: model.ugi,
  natint: model.natint,
  w10: model.w10,
  quants: Object.fromEntries(
    Object.entries(model.quants).flatMap(([quant, file]) => (file ? [[quant, { sizeGb: file.sizeGb, fileCount: file.fileCount }]] : [])),
  ),
  gguf: model.gguf,
  vision: model.vision,
  platform: "computer",
  untested: model.untested,
}))

export function modelById(id: string): SnapshotModel | undefined {
  return MODELS.find((model) => model.id === id)
}
