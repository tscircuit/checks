import type { PowerInrushPath } from "circuit-json"
export function requestChargingLimits(
  paths: PowerInrushPath[],
  source: string,
) {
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
