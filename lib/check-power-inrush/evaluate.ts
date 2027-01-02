import type { PowerInrushPath } from "circuit-json"
export function evaluate(path: PowerInrushPath) {
  const {
    capacitance,
    nominal_voltage: voltage,
    max_charging_current: budget,
    estimated_charging_current: estimate,
    nominal_current_limit: limit,
  } = path
  if (budget === 0) return "exhausted"
  if (budget !== undefined && voltage !== undefined) {
    // Assume the bank starts at 0 V. C × V / I is a lower bound on charge time.
    path.minimum_charge_time = (capacitance * voltage) / budget
  }
  // A modeled switch ramp can give an estimate without the final voltage.
  if (budget !== undefined && estimate !== undefined)
    return estimate > budget ? "over_budget" : undefined
  // Screening heuristics from #657: flag bulk banks (100 µF) or at least
  // 1 ms of charging. Allow for rounding when summing parallel capacitors.
  const large =
    path.minimum_charge_time === undefined
      ? capacitance >= 100e-6 * (1 - 1e-12)
      : path.minimum_charge_time >= 1e-3 * (1 - 1e-12)
  if (!large) return
  if (budget === undefined || voltage === undefined) return "missing_budget"
  if (limit !== undefined && limit > budget) return "limit_above_budget"
  return "missing_model"
}

export type Reason = NonNullable<ReturnType<typeof evaluate>>
