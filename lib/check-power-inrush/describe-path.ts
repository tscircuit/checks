import type { PowerInrushPath } from "circuit-json"
import type { Reason } from "./evaluate"
import { requestChargingLimits } from "./request-charging-limits"

export function describePath({
  path,
  reason,
  source,
  rail,
  device,
  setting,
}: {
  path: PowerInrushPath
  reason: Reason
  source: string
  rail: string
  device?: string
  setting?: string
}) {
  const {
    nominal_current_limit: limit,
    estimated_charging_current: estimate,
    minimum_charge_time: time,
  } = path
  const load = Number((path.capacitance * 1e6).toPrecision(4))
  const prefix = `${rail} has ${load} µF${device ? " behind " + device : ""}. `
  const currentLimit =
    limit === undefined
      ? ""
      : `${setting} sets a nominal ${Number(limit.toPrecision(3))} A current limit. `
  const ramp =
    estimate === undefined
      ? ""
      : ` Ramp estimate assumes 120% of nominal load capacitance and 50% effective timing capacitance at ${setting}.`
  if (reason === "missing_budget")
    return prefix + currentLimit + requestChargingLimits([path], source) + ramp
  if (reason === "exhausted")
    return (
      prefix +
      `No current is available on ${source} to charge this bank.` +
      ramp
    )
  const budget = Number(path.max_charging_current!.toPrecision(3)) + " A"
  const duration =
    time === undefined
      ? ""
      : `Charging from 0 V to ${Number(path.nominal_voltage!.toPrecision(3))} V needs at least ${Number((time * 1e3).toPrecision(3))} ms at ${budget}. `
  if (reason === "missing_model")
    return (
      prefix +
      currentLimit +
      "High inrush current may occur at switch-on. " +
      duration +
      `Check that the peak charging current on ${source} stays within ${budget} at switch-on.`
    )
  const risk =
    reason === "limit_above_budget"
      ? currentLimit +
        `This can allow inrush above the ${budget} budget on ${source}. `
      : `Estimated inrush of ${Number(estimate!.toPrecision(3))} A exceeds the ${budget} budget on ${source}. `
  return prefix + risk + duration + "Check the ramp or add precharge." + ramp
}
