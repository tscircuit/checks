import type {
  AnyCircuitElement,
  PowerInrushPath,
  SourcePowerInrushWarning,
} from "circuit-json"
import { readableName } from "./readable-name"
import { getCapacitiveLoadCandidates } from "./get-capacitive-load-candidates"
import { resolveRail } from "./resolve-rail"
import { evaluate } from "./evaluate"
import { describePath } from "./describe-path"
import { requestChargingLimits } from "./request-charging-limits"
import type { Pin } from "./identify-switch"

export function checkPowerInrush(
  json: AnyCircuitElement[],
): SourcePowerInrushWarning[] {
  if (
    !json.some(
      (e) => e.type === "source_component" && e.ftype === "simple_capacitor",
    )
  )
    return []
  const {
    capacitiveLoadCandidates,
    groundedComponentsByNet,
    sourceNetsByNetId,
  } = getCapacitiveLoadCandidates(json)
  const warnings: SourcePowerInrushWarning[] = []
  const missing = new Map<Pin["net"], SourcePowerInrushWarning>()
  for (const {
    input,
    output,
    device,
    ground,
    setting,
    role,
  } of capacitiveLoadCandidates) {
    const from = resolveRail(sourceNetsByNetId.get(input))
    const to = resolveRail(sourceNetsByNetId.get(output))
    const path: PowerInrushPath = {
      input_source_net_id: from?.source_net_id,
      output_source_net_id: to?.source_net_id,
      switch_source_component_id: device?.source_component_id,
      nominal_voltage: to?.nominal_voltage ?? from?.nominal_voltage,
      max_charging_current:
        to?.max_charging_current ?? from?.max_charging_current,
      capacitance: 0,
      capacitor_source_component_ids: [],
    }
    for (const groundedComponent of groundedComponentsByNet.get(output) ?? []) {
      if (ground && ground !== groundedComponent.ground) continue
      const { part } = groundedComponent
      if (
        part.ftype !== "simple_capacitor" ||
        !Number.isFinite(part.capacitance) ||
        part.capacitance <= 0
      )
        continue
      path.capacitance += part.capacitance
      path.capacitor_source_component_ids.push(part.source_component_id)
    }
    if (!path.capacitance) continue
    if (
      role === "limit" &&
      setting?.ftype === "simple_resistor" &&
      setting.resistance > 0
    ) {
      // TI TPS1H100-Q1, equation 2: CL threshold × current ratio / RCL.
      path.nominal_current_limit = (1.233 * 2000) / setting.resistance
      path.setting_source_component_id = setting.source_component_id
    }
    if (
      role === "ramp" &&
      setting?.ftype === "simple_capacitor" &&
      setting.capacitance > 0
    ) {
      // TPS26630 table 6.5: I = Cload × gain × IdVdT / CdVdT.
      // Screen at +20% load capacitance and 50% effective timing capacitance.
      path.estimated_charging_current =
        (path.capacitance * 1.2 * 26 * 2.225e-6) / (setting.capacitance * 0.5)
      path.setting_source_component_id = setting.source_component_id
    }
    const reason = evaluate(path)
    if (!reason) continue
    const local = to?.max_charging_current !== undefined
    const supply = local ? to : (from ?? to)
    const key = local ? output : input
    const source = readableName("unnamed rail", supply)
    const existing = missing.get(key)
    if (reason === "missing_budget" && existing) {
      existing.paths.push(path)
      existing.message =
        `${existing.paths.length} independent capacitor banks on ${source}. ` +
        requestChargingLimits(existing.paths, source)
      continue
    }
    const message = describePath({
      path,
      reason,
      source,
      rail: readableName("unnamed rail", to),
      device: device && readableName("unnamed switch", device),
      setting:
        setting &&
        readableName(
          role === "limit" ? "unnamed resistor" : "unnamed capacitor",
          setting,
        ),
    })
    const id =
      device?.source_component_id ??
      to?.source_net_id ??
      path.capacitor_source_component_ids[0]
    const warning: SourcePowerInrushWarning = {
      type: "source_power_inrush_warning",
      warning_type: "source_power_inrush_warning",
      source_power_inrush_warning_id: "source_power_inrush_warning_" + id,
      message,
      paths: [path],
      subcircuit_id: device?.subcircuit_id ?? to?.subcircuit_id,
    }
    if (reason === "missing_budget") missing.set(key, warning)
    warnings.push(warning)
  }
  return warnings
}
