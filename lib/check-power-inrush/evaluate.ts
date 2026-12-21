// Structural types keep the rule usable with circuit-json peers predating
// startup metadata, including old saved exports.
export type Startup = {
  voltage: number
  available_current: number
  max_slew_rate?: number
  min_precharge_resistance?: number
}
export type ChargingPath = {
  input_source_net_id?: string
  output_source_net_id?: string
  switch_source_component_id?: string
  setting_source_component_id?: string
  capacitor_source_component_ids: string[]
  capacitance: number
  voltage?: number
  available_current?: number
  nominal_current_limit?: number
  estimated_charging_current?: number
  minimum_charge_time?: number
}

export function evaluate(path: ChargingPath) {
  const {
    capacitance,
    voltage,
    available_current: budget,
    estimated_charging_current: estimate,
    nominal_current_limit: limit,
  } = path
  if (budget === 0) return "exhausted"
  if (budget !== undefined && voltage !== undefined) {
    // Ideal lower bound, never an estimate of the actual rise time.
    path.minimum_charge_time = (capacitance * voltage) / budget
    if (estimate !== undefined)
      return estimate > budget ? "over_budget" : undefined
  }
  // These thresholds govern requests for missing data, never measured limits.
  const large =
    path.minimum_charge_time === undefined
      ? capacitance >= 100e-6 * (1 - 1e-12)
      : path.minimum_charge_time >= 1e-3 * (1 - 1e-12)
  if (!large) return
  if (budget === undefined) return "missing_budget"
  if (limit !== undefined && limit > budget) return "limit_above_budget"
  return "missing_model"
}

export function formatValue(n: number) {
  return Number(n.toPrecision(3)).toString()
}
export type Reason = NonNullable<ReturnType<typeof evaluate>>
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
  if (reason === "missing_budget") {
    return (
      prefix +
      info +
      "Check inrush at switch-on. Set startup voltage and availableCurrent on " +
      source +
      "."
    )
  }
  if (reason === "exhausted")
    return (
      prefix +
      "No startup current is available on " +
      source +
      " to charge this bank."
    )
  if (reason === "missing_model") {
    return (
      prefix +
      info +
      "Check startup inrush. Specify the maximum slew rate or precharge resistance on " +
      rail +
      "."
    )
  }
  const budget = fmt(path.available_current!) + " A"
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
  return (
    prefix +
    risk +
    "Charging to " +
    fmt(path.voltage!) +
    " V needs at least " +
    fmt(path.minimum_charge_time! * 1e3) +
    " ms at " +
    budget +
    ". Check the ramp or add precharge."
  )
}
