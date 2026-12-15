import type { FitLabel } from "../fit/types"

export function formatGb(value: number | null | undefined, digits = 2): string {
  if (value == null || Number.isNaN(value)) return "—"
  return value.toFixed(digits).replace(/(\.\d*?)0+$/, "$1").replace(/\.$/, "")
}

export function formatCtx(ctx: number): string {
  if (ctx % 1024 === 0) return `${ctx / 1024}K`
  return String(ctx)
}

export function formatPct(value: number | null): string {
  if (value == null) return "—"
  return `${(value * 100).toFixed(1)}%`
}

export function formatScore(value: number | null, unscored: boolean): string {
  if (value == null) return unscored ? "not scored yet" : "—"
  return formatGb(value, 2)
}

export function verdictClass(label: FitLabel): string {
  switch (label) {
    case "fits":
      return "verdict-fits"
    case "slow":
      return "verdict-tight"
    case "no":
      return "verdict-no"
    default: {
      const neverLabel: never = label
      return neverLabel
    }
  }
}

export function verdictText(label: FitLabel): string {
  switch (label) {
    case "fits":
      return "fits"
    case "slow":
      return "tight (slow)"
    case "no":
      return "won't fit"
    default: {
      const neverLabel: never = label
      return neverLabel
    }
  }
}
