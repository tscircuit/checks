// Structural types keep the rule usable with circuit-json peers predating
// net charging constraints, including old saved exports.
export type ChargingLimits = {
  nominal_voltage?: number
  max_charging_current?: number
}
export type ChargingPath = {
  input_source_net_id?: string
  output_source_net_id?: string
  switch_source_component_id?: string
  setting_source_component_id?: string
  capacitor_source_component_ids: string[]
  capacitance: number
  nominal_voltage?: number
  max_charging_current?: number
  nominal_current_limit?: number
  estimated_charging_current?: number
  minimum_charge_time?: number
}

export function evaluate(path: ChargingPath) {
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
  // These thresholds govern requests for missing data, never measured limits.
  const large =
    path.minimum_charge_time === undefined
      ? capacitance >= 100e-6 * (1 - 1e-12)
      : path.minimum_charge_time >= 1e-3 * (1 - 1e-12)
  if (!large) return
  if (budget === undefined || voltage === undefined) return "missing_budget"
  if (limit !== undefined && limit > budget) return "limit_above_budget"
  return "missing_model"
}

export function formatValue(n: number) {
  return Number(n.toPrecision(3)).toString()
}
export type Reason = NonNullable<ReturnType<typeof evaluate>>
export function requestChargingLimits(paths: ChargingPath[], source: string) {
  const missing = []
  if (
    paths.some(
      (p) =>
        p.nominal_voltage === undefined &&
        p.estimated_charging_current === undefined,
    )
  )
    missing.push("nominalVoltage")
  if (paths.some((p) => p.max_charging_current === undefined))
    missing.push("maxChargingCurrent")
  return (
    "High inrush current may occur at switch-on. Set " +
    missing.join(" and ") +
    " on " +
    source +
    " to check the charging budget."
  )
}

export function describePath(
  path: ChargingPath,
  reason: Reason,
  source: string,
  rail: string,
  device: string,
  setting: string,
) {
  const fmt = formatValue
  const load = Number((path.capacitance * 1e6).toPrecision(4)) + " µF"
  const prefix =
    rail + " has " + load + (device ? " behind " + device : "") + ". "
  const limit = path.nominal_current_limit
  const info =
    limit !== undefined
      ? setting + " sets a nominal " + fmt(limit) + " A current limit. "
      : ""
  if (reason === "missing_budget")
    return prefix + info + requestChargingLimits([path], source)
  if (reason === "exhausted")
    return (
      prefix + "No current is available on " + source + " to charge this bank."
    )
  const budget = fmt(path.max_charging_current!) + " A"
  const time =
    path.minimum_charge_time === undefined
      ? ""
      : "Charging from 0 V to " +
        fmt(path.nominal_voltage!) +
        " V needs at least " +
        fmt(path.minimum_charge_time * 1e3) +
        " ms at " +
        budget +
        ". "
  if (reason === "missing_model") {
    return (
      prefix +
      info +
      "High inrush current may occur at switch-on. " +
      time +
      "Check that the peak charging current on " +
      source +
      " stays within " +
      budget +
      " at switch-on."
    )
  }
  const risk =
    reason === "limit_above_budget"
      ? info +
        "This can allow inrush above the " +
        budget +
        " budget on " +
        source +
        ". "
      : "Estimated inrush of " +
        fmt(path.estimated_charging_current!) +
        " A exceeds the " +
        budget +
        " budget on " +
        source +
        ". "
  return prefix + risk + time + "Check the ramp or add precharge."
}
