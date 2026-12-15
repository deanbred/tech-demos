/**
 * Python 3 round(): half away from the trailing digit goes to even.
 * uai uses round(x, 1) for budgets and round(x, 4) for percentiles.
 */
export function pythonRound(value: number, digits: number): number {
  if (!Number.isFinite(value)) return value
  const sign = value < 0 ? -1 : 1
  const factor = 10 ** digits
  const scaled = Math.abs(value) * factor
  const floor = Math.floor(scaled)
  const diff = scaled - floor
  let whole: number
  if (diff > 0.5 + 1e-8) whole = floor + 1
  else if (diff < 0.5 - 1e-8) whole = floor
  else whole = floor % 2 === 0 ? floor : floor + 1
  return (sign * whole) / factor
}

/** uai/fit.py _n — trim trailing zeros for short messages. */
export function formatTrimmed(value: number, digits = 1): string {
  const rounded = pythonRound(value, digits)
  return rounded.toFixed(digits).replace(/0+$/, "").replace(/\.$/, "")
}
