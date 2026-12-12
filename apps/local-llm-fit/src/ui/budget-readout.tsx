import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import type { BudgetResult } from "../fit/budget"
import { formatGb } from "./format"

export function BudgetReadout({ budget, simulated }: { budget: BudgetResult; simulated: boolean }) {
  return (
    <Card>
      <CardHeader>
        <CardTitle>Budget</CardTitle>
      </CardHeader>
      <CardContent className="grid gap-2 text-sm">
        <p>
          <span className="text-muted-foreground">Mode </span>
          <strong>{budget.mode}</strong>
          {simulated ? <span className="ml-2 text-xs uppercase tracking-wide text-muted-foreground">simulated</span> : null}
        </p>
        <p className="text-2xl font-medium tabular-nums" data-testid="budget-gb">
          {formatGb(budget.budgetGb, 1)} GB
        </p>
        <p data-testid="budget-rule">{budget.rule}</p>
        {budget.mode === "gpu" ? (
          <p className="text-muted-foreground">
            Tight boundary (VRAM + 50% RAM): {formatGb(budget.vramGb + 0.5 * budget.ramGb, 1)} GB. uai calls a model that
            only fits inside that line slow.
          </p>
        ) : (
          <p className="text-muted-foreground">Tight (slow) applies only in GPU mode. This budget does not use it.</p>
        )}
      </CardContent>
    </Card>
  )
}
