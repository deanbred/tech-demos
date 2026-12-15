import { useState } from "react"
import { Button } from "@/components/ui/button"
import { groupByPair, type RankedModel } from "../rank/rank"
import { formatCtx, formatGb, formatPct, formatScore, verdictClass, verdictText } from "./format"

type SortKey = "rank" | "size" | "ugi" | "natint"
type SortDir = "ascending" | "descending"

const collator = new Intl.Collator(undefined, { numeric: true, sensitivity: "base" })

type Props = {
  rows: RankedModel[]
  selectedId: string
  showPairs: boolean
  onShowPairs: (value: boolean) => void
  onSelect: (id: string) => void
}

export function RankedTable({ rows, selectedId, showPairs, onShowPairs, onSelect }: Props) {
  const [sort, setSort] = useState<{ key: SortKey; dir: SortDir }>({ key: "rank", dir: "descending" })
  const [status, setStatus] = useState("Sorted by uai rank, best first.")

  function activate(key: SortKey) {
    const next: { key: SortKey; dir: SortDir } =
      sort.key !== key ? { key, dir: "ascending" } : { key, dir: sort.dir === "ascending" ? "descending" : "ascending" }
    setSort(next)
    const ordered = displayRows(rows, next, showPairs)
    const label = key === "rank" ? "uai rank" : key === "size" ? "file size" : key === "ugi" ? "UGI" : "NatInt"
    setStatus(`Sorted by ${label}, ${next.dir}, ${ordered.length} rows.`)
  }

  const visible = displayRows(rows, sort, showPairs)

  return (
    <section className="grid gap-3" aria-labelledby="table-heading">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 id="table-heading" className="text-base font-medium">
            Ranked models
          </h2>
          <p className="text-sm text-muted-foreground">
            Verdicts use estimated KV at 8K (weights + 1.0 GB + estimated cache). Percentiles are within this snapshot,
            by kind. Unscored models say “not scored yet”.
          </p>
        </div>
        <Button type="button" variant={showPairs ? "default" : "outline"} aria-pressed={showPairs} onClick={() => onShowPairs(!showPairs)}>
          {showPairs ? "Showing pairs" : "Show pairs"}
        </Button>
      </div>
      <p className="sr-only" role="status">
        {status}
      </p>
      <div
        className="max-h-[32rem] max-w-full overflow-auto rounded-lg border"
        role="region"
        aria-labelledby="models-caption"
        tabIndex={0}
      >
        <table className="w-full caption-bottom border-collapse text-sm">
          <caption id="models-caption" className="sr-only">
            Snapshot models ranked by the uai fit rule, with estimated KV
          </caption>
          <thead className="sticky top-0 z-10 bg-muted text-left">
            <tr>
              <SortHeader label="Model" sortKey="rank" sort={sort} onSort={activate} />
              <th scope="col" className="px-2 py-2 font-medium">Verdict</th>
              <th scope="col" className="px-2 py-2 font-medium">Kind</th>
              <SortHeader label="UGI" sortKey="ugi" sort={sort} onSort={activate} numeric />
              <SortHeader label="NatInt" sortKey="natint" sort={sort} onSort={activate} numeric />
              <th scope="col" className="px-2 py-2 font-medium">Answers/10</th>
              <th scope="col" className="px-2 py-2 font-medium">UGI %ile</th>
              <th scope="col" className="px-2 py-2 font-medium">NatInt %ile</th>
              <th scope="col" className="px-2 py-2 font-medium">Composite</th>
              <th scope="col" className="px-2 py-2 font-medium">Quant</th>
              <SortHeader label="File GB" sortKey="size" sort={sort} onSort={activate} numeric />
              <th scope="col" className="px-2 py-2 font-medium">Need at 8K</th>
              <th scope="col" className="px-2 py-2 font-medium">Context (est.)</th>
              <th scope="col" className="px-2 py-2 font-medium">Why not</th>
            </tr>
          </thead>
          <tbody>
            {visible.map((row) => {
              const unscored = row.model.ugi == null && row.model.natint == null
              const selected = row.model.id === selectedId
              return (
                <tr
                  key={row.model.id}
                  id={`model-${row.model.id}`}
                  data-testid={`row-${row.model.id}`}
                  aria-current={selected ? "true" : undefined}
                  className={selected ? "bg-muted" : undefined}
                  onClick={() => onSelect(row.model.id)}
                >
                  <td className="px-2 py-1.5">
                    <div className="w-44">
                      <button
                        type="button"
                        className="text-left font-medium underline-offset-2 hover:underline focus-visible:outline focus-visible:outline-2"
                        onClick={(event) => {
                          event.stopPropagation()
                          onSelect(row.model.id)
                        }}
                      >
                        {row.model.name}
                      </button>
                      {row.model.vision ? <span className="ml-1 text-xs text-muted-foreground">vision</span> : null}
                    </div>
                  </td>
                  <td className="px-2 py-1.5">
                    <span className={`inline-flex whitespace-nowrap rounded-md px-2 py-0.5 text-xs font-medium ${verdictClass(row.label)}`}>
                      {verdictText(row.label)}
                    </span>
                  </td>
                  <td className="px-2 py-1.5">{row.model.kind}</td>
                  <td className="px-2 py-1.5 tabular-nums">{formatScore(row.model.ugi, unscored)}</td>
                  <td className="px-2 py-1.5 tabular-nums">{formatScore(row.model.natint, unscored)}</td>
                  <td className="px-2 py-1.5 tabular-nums">{formatScore(row.model.w10, unscored)}</td>
                  <td className="px-2 py-1.5 tabular-nums">{formatPct(row.ugiPct)}</td>
                  <td className="px-2 py-1.5 tabular-nums">{formatPct(row.natintPct)}</td>
                  <td className="px-2 py-1.5 tabular-nums">{row.composite == null ? "not scored yet" : formatGb(row.composite, 4)}</td>
                  <td className="px-2 py-1.5">
                    {row.quant ?? "—"}
                    {row.split ? <span className="block text-xs">split GGUF: Ollama cannot download split files</span> : null}
                  </td>
                  <td className="px-2 py-1.5 tabular-nums">{row.sizeGb == null ? "—" : formatGb(row.sizeGb, 1)}</td>
                  <td className="px-2 py-1.5 whitespace-nowrap tabular-nums">{row.need8k == null ? "—" : `${formatGb(row.need8k)} est.`}</td>
                  <td className="px-2 py-1.5 whitespace-nowrap tabular-nums">{formatCtx(row.numCtx)} est.</td>
                  <td className="max-w-48 px-2 py-1.5 text-muted-foreground">{row.whyNot ?? ""}</td>
                </tr>
              )
            })}
          </tbody>
        </table>
      </div>
    </section>
  )
}

function numericValue(row: RankedModel, key: Exclude<SortKey, "rank">): number | null {
  switch (key) {
    case "size":
      return row.sizeGb
    case "ugi":
      return row.model.ugi
    case "natint":
      return row.model.natint
    default: {
      const neverKey: never = key
      return neverKey
    }
  }
}

function displayRows(rows: RankedModel[], sort: { key: SortKey; dir: SortDir }, showPairs: boolean): RankedModel[] {
  const factor = sort.dir === "ascending" ? 1 : -1
  let ordered = rows
  if (sort.key === "rank") {
    ordered = sort.dir === "descending" ? rows : [...rows].reverse()
  } else {
    const key = sort.key
    ordered = [...rows].sort((a, b) => {
      const av = numericValue(a, key)
      const bv = numericValue(b, key)
      if (av == null && bv == null) return collator.compare(a.model.name, b.model.name)
      if (av == null) return 1
      if (bv == null) return -1
      if (av !== bv) return (av - bv) * factor
      return collator.compare(a.model.name, b.model.name)
    })
  }
  return showPairs ? groupByPair(ordered) : ordered
}

function SortHeader({
  label,
  sortKey,
  sort,
  onSort,
  numeric = false,
}: {
  label: string
  sortKey: SortKey
  sort: { key: SortKey; dir: SortDir }
  onSort: (key: SortKey) => void
  numeric?: boolean
}) {
  const active = sort.key === sortKey
  return (
    <th scope="col" aria-sort={active ? sort.dir : undefined} data-type={numeric ? "number" : "text"} className="p-0 font-medium">
      <button
        type="button"
        className="w-full px-2 py-2 text-left focus-visible:outline focus-visible:outline-2"
        aria-description="Sortable"
        onClick={() => onSort(sortKey)}
      >
        {label}
        {active ? <span aria-hidden="true">{sort.dir === "ascending" ? " ↑" : " ↓"}</span> : null}
      </button>
    </th>
  )
}
