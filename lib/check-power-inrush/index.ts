import type {
  AnyCircuitElement,
  SourceNet,
  SourceComponentBase,
} from "circuit-json"
import { getSourcePortConnectivityMapFromCircuitJson } from "circuit-json-to-connectivity-map"
import { sanitizeReadableName } from "../util/get-readable-names"
import {
  describePath,
  evaluate,
  type ChargingPath,
  requestChargingLimits,
  type ChargingLimits,
} from "./evaluate"
import { identifySwitch, nominalLimit, rampEstimate, type Pin } from "./models"

type Part = SourceComponentBase & {
  do_not_place?: boolean
  capacitance?: number
  resistance?: number
}
type Rail = SourceNet & ChargingLimits
type Finding = {
  message: string
  paths: ChargingPath[]
  subcircuit_id?: string
} & (
  | { type: "source_power_inrush_hint"; source_power_inrush_hint_id: string }
  | {
      type: "source_power_inrush_warning"
      warning_type: "source_power_inrush_warning"
      source_power_inrush_warning_id: string
    }
)
function append<T>(map: Map<string, T[]>, key: string, value: T) {
  const group = map.get(key)
  if (group) group.push(value)
  else map.set(key, [value])
}
function railName(rail?: Rail) {
  return sanitizeReadableName(
    rail?.name,
    rail?.source_net_id ?? "",
    "unnamed rail",
  )
}
function partName(part: Part, label: string) {
  return sanitizeReadableName(part.name, part.source_component_id, label)
}

function hasChargingConstraint(rail?: Rail) {
  return (
    rail?.max_charging_current !== undefined ||
    rail?.max_slew_rate !== undefined ||
    rail?.min_precharge_resistance !== undefined
  )
}

function getRail(aliases: Rail[] = []) {
  const specified = aliases.filter(
    (n) => n.nominal_voltage !== undefined || hasChargingConstraint(n),
  )
  if (specified.length <= 1) return specified[0] ?? aliases[0]
  // Keep independent declarations on aliases. Never choose between conflicting values.
  const rail = { ...specified[0] }
  for (const field of [
    "nominal_voltage",
    "max_charging_current",
    "max_slew_rate",
    "min_precharge_resistance",
  ] as const) {
    const values = new Set(
      specified.map((n) => n[field]).filter((v) => v !== undefined),
    )
    rail[field] = values.size === 1 ? values.values().next().value : undefined
  }
  return rail
}

/** Screen independent charging events using source connectivity only. */
export function checkPowerInrush(circuitJson: AnyCircuitElement[]): Finding[] {
  if (
    !circuitJson.some(
      (e) => e.type === "source_component" && e.ftype === "simple_capacitor",
    )
  )
    return []
  const dnp = new Set<string>()
  for (const e of circuitJson) {
    if (
      (e.type === "pcb_component" ||
        e.type === "schematic_component" ||
        e.type === "source_component") &&
      "do_not_place" in e &&
      e.do_not_place &&
      e.source_component_id
    )
      dnp.add(e.source_component_id)
  }
  const graph = getSourcePortConnectivityMapFromCircuitJson(circuitJson)
  const nets = new Map<string, Rail[]>()
  const pins = new Map<string, Pin[]>()
  const pinCount = new Map<string, number>()
  const parts = new Map<string, Part>()
  const grounds = new Set<string>()
  for (const e of circuitJson) {
    if (e.type === "source_net") {
      const net = graph.getNetConnectedToId(e.source_net_id)
      if (!net) continue
      append(nets, net, e)
      if (e.is_ground) grounds.add(net)
    }
    if (e.type === "source_component" && !dnp.has(e.source_component_id))
      parts.set(e.source_component_id, e)
    if (
      e.type !== "source_port" ||
      !e.source_component_id ||
      dnp.has(e.source_component_id)
    )
      continue
    const net = graph.getNetConnectedToId(e.source_port_id)
    if (!net) continue
    append(pins, e.source_component_id, { net, port: e })
    pinCount.set(net, (pinCount.get(net) ?? 0) + 1)
    if (e.provides_ground) grounds.add(net)
  }

  const shunts = new Map<string, { part: Part; ground: string }[]>()
  const hotPlug = new Set<string>()
  for (const [id, part] of parts) {
    const terminals = pins.get(id) ?? []
    if (
      part.ftype === "simple_connector" ||
      part.ftype === "simple_pin_header"
    ) {
      for (const pin of terminals)
        if (pin.port.provides_power) hotPlug.add(pin.net)
    }
    if (part.ftype !== "simple_capacitor" && part.ftype !== "simple_resistor")
      continue
    const ends = [...new Set(terminals.map((p) => p.net))]
    if (ends.length !== 2) continue
    const ground = ends.find((n) => grounds.has(n))
    const rail = ends.find((n) => !grounds.has(n))
    if (ground && rail) append(shunts, rail, { part, ground })
  }
  function programmingPart(net: string | undefined, ground: string) {
    if (!net || pinCount.get(net) !== 2) return
    const pair = shunts.get(net)
    if (pair?.length === 1 && pair[0].ground === ground) return pair[0].part
  }

  const found: Finding[] = []
  const grouped = new Map<string, Finding>()
  function assess(
    input: string,
    output: string,
    sw?: Part,
    ground?: string,
    limit?: Part,
    ramp?: Part,
  ) {
    const caps = (shunts.get(output) ?? []).filter(
      (s) =>
        (!ground || s.ground === ground) &&
        s.part.ftype === "simple_capacitor" &&
        s.part.capacitance &&
        s.part.capacitance > 0 &&
        Number.isFinite(s.part.capacitance),
    )
    if (!caps.length) return
    const from = getRail(nets.get(input))
    const to = getRail(nets.get(output))
    // Prefer a local limit for this bank. The supply can provide either value independently.
    const voltage = to?.nominal_voltage ?? from?.nominal_voltage
    const budget = to?.max_charging_current ?? from?.max_charging_current
    const path: ChargingPath = {
      input_source_net_id: from?.source_net_id,
      output_source_net_id: to?.source_net_id,
      switch_source_component_id: sw?.source_component_id,
      capacitor_source_component_ids: caps.map(
        (s) => s.part.source_component_id,
      ),
      capacitance: caps.reduce((c, s) => c + s.part.capacitance!, 0),
    }
    if (voltage !== undefined) path.nominal_voltage = voltage
    if (budget !== undefined) path.max_charging_current = budget
    if (
      limit?.ftype === "simple_resistor" &&
      limit.resistance &&
      limit.resistance > 0
    ) {
      path.setting_source_component_id = limit.source_component_id
      path.nominal_current_limit = nominalLimit(limit.resistance)
    }
    // A slew or series resistance on the input does not constrain a later enable.
    const bounds: number[] = []
    if (to?.max_slew_rate) bounds.push(path.capacitance * to.max_slew_rate)
    if (to?.min_precharge_resistance && voltage !== undefined)
      bounds.push(voltage / to.min_precharge_resistance)
    if (bounds.length) path.estimated_charging_current = Math.min(...bounds)
    else if (
      ramp?.ftype === "simple_capacitor" &&
      ramp.capacitance &&
      ramp.capacitance > 0
    ) {
      path.setting_source_component_id = ramp.source_component_id
      path.estimated_charging_current = rampEstimate(
        path.capacitance,
        ramp.capacitance,
      )
    }
    const reason = evaluate(path)
    if (!reason) return
    const local = to?.max_charging_current !== undefined
    const source = railName(local ? to : (from ?? to))
    const budgetNet = local ? output : input
    let message = describePath(
      path,
      reason,
      source,
      railName(to),
      sw ? partName(sw, "unnamed switch") : "",
      limit ? partName(limit, "unnamed resistor") : "",
    )
    if (ramp && path.setting_source_component_id === ramp.source_component_id) {
      message +=
        " Ramp estimate assumes 120% of nominal load capacitance and 50% effective timing capacitance at " +
        partName(ramp, "unnamed capacitor") +
        "."
    }
    const id =
      sw?.source_component_id ??
      to?.source_net_id ??
      caps[0].part.source_component_id
    const subcircuit_id = sw?.subcircuit_id ?? to?.subcircuit_id
    if (reason === "missing_budget" || reason === "missing_model") {
      const request =
        reason === "missing_budget" ? grouped.get(budgetNet) : undefined
      if (request) {
        request.paths.push(path)
        request.message =
          request.paths.length +
          " independent capacitor banks on " +
          source +
          ". " +
          requestChargingLimits(request.paths, source)
        return
      }
      const hint: Finding = {
        type: "source_power_inrush_hint",
        source_power_inrush_hint_id: "source_power_inrush_hint_" + id,
        message,
        paths: [path],
        subcircuit_id,
      }
      if (reason === "missing_budget") grouped.set(budgetNet, hint)
      found.push(hint)
    } else {
      found.push({
        type: "source_power_inrush_warning",
        warning_type: "source_power_inrush_warning",
        source_power_inrush_warning_id: "source_power_inrush_warning_" + id,
        message,
        paths: [path],
        subcircuit_id,
      })
    }
  }

  const switched = new Set<string>()
  for (const [id, part] of parts) {
    const sw = identifySwitch(part.manufacturer_part_number, pins.get(id) ?? [])
    if (
      !sw ||
      !grounds.has(sw.ground) ||
      sw.input === sw.output ||
      grounds.has(sw.input) ||
      grounds.has(sw.output)
    )
      continue
    switched.add(sw.output)
    assess(
      sw.input,
      sw.output,
      part,
      sw.ground,
      programmingPart(sw.limit, sw.ground),
      programmingPart(sw.ramp, sw.ground),
    )
  }
  for (const rail of shunts.keys()) {
    if (
      !switched.has(rail) &&
      (hotPlug.has(rail) || hasChargingConstraint(getRail(nets.get(rail))))
    )
      assess(rail, rail)
  }
  return found
}
