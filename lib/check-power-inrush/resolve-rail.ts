import type { SourceNet } from "circuit-json"
export function resolveRail(aliases: SourceNet[] = []) {
  const specified = aliases.filter(
    (n) =>
      n.nominal_voltage !== undefined || n.max_charging_current !== undefined,
  )
  if (specified.length <= 1) return specified[0] ?? aliases[0]
  // Keep independent declarations on aliases. Never choose between conflicting values.
  const rail = { ...specified[0] }
  for (const field of ["nominal_voltage", "max_charging_current"] as const) {
    const declarations = new Set(
      specified.map((n) => n[field]).filter((v) => v !== undefined),
    )
    rail[field] =
      declarations.size === 1 ? declarations.values().next().value : undefined
  }
  return rail
}
