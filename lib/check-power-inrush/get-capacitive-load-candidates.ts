import { cju } from "@tscircuit/circuit-json-util"
import type {
  AnyCircuitElement,
  SourceNet,
  SourcePort,
  SourceComponentBase,
} from "circuit-json"
import { getSourcePortConnectivityMapFromCircuitJson } from "circuit-json-to-connectivity-map"
import { identifySwitch, type Pin } from "./identify-switch"
import { resolveRail } from "./resolve-rail"

type Part = Extract<AnyCircuitElement, { type: "source_component" }>
type ComponentId = SourceComponentBase["source_component_id"]
type NetId = Pin["net"]
type GroundedComponent = { part: Part; ground: NetId }
type CapacitiveLoadCandidate = {
  input: NetId
  output: NetId
  device?: SourceComponentBase
  ground?: NetId
  setting?: Part
  role?: "limit" | "ramp"
}

export function getCapacitiveLoadCandidates(json: AnyCircuitElement[]) {
  const db = cju(json)
  const graph = getSourcePortConnectivityMapFromCircuitJson(json)
  const omitted = new Set<ComponentId>()
  for (const part of [
    ...db.pcb_component.list(),
    ...db.schematic_component.list(),
  ]) {
    if ("do_not_place" in part && part.do_not_place && part.source_component_id)
      omitted.add(part.source_component_id)
  }
  const parts = db.source_component.list() as Part[]
  for (const part of parts)
    if (part.do_not_place) omitted.add(part.source_component_id)
  const grounds = new Set<NetId>()
  const sourceNetsByNetId = new Map<NetId, SourceNet[]>()
  for (const rail of db.source_net.list() as SourceNet[]) {
    const net = graph.getNetConnectedToId(rail.source_net_id)
    if (!net) continue
    const aliases = sourceNetsByNetId.get(net) ?? []
    aliases.push(rail)
    sourceNetsByNetId.set(net, aliases)
    if (rail.is_ground) grounds.add(net)
  }
  const pins = new Map<ComponentId, Pin[]>()
  const pinCount = new Map<NetId, number>()
  for (const port of db.source_port.list() as SourcePort[]) {
    const id = port.source_component_id
    if (!id || omitted.has(id)) continue
    const net = graph.getNetConnectedToId(port.source_port_id)
    if (!net) continue
    const terminals = pins.get(id) ?? []
    terminals.push({ net, port })
    pins.set(id, terminals)
    pinCount.set(net, (pinCount.get(net) ?? 0) + 1)
    if (port.provides_ground) grounds.add(net)
  }

  const groundedComponentsByNet = new Map<NetId, GroundedComponent[]>()
  const hotPlug = new Set<NetId>()
  const capacitiveLoadCandidates: CapacitiveLoadCandidate[] = []
  for (const part of parts) {
    if (omitted.has(part.source_component_id)) continue
    const terminals = pins.get(part.source_component_id) ?? []
    if (
      part.ftype === "simple_connector" ||
      part.ftype === "simple_pin_header"
    ) {
      for (const pin of terminals)
        if (pin.port.provides_power) hotPlug.add(pin.net)
    }
    if (part.ftype === "simple_capacitor" || part.ftype === "simple_resistor") {
      const ends = [...new Set(terminals.map((p) => p.net))]
      if (ends.length !== 2) continue
      const ground = ends.find((n) => grounds.has(n))
      const rail = ends.find((n) => !grounds.has(n))
      if (!ground || !rail) continue
      const group = groundedComponentsByNet.get(rail) ?? []
      group.push({ part, ground })
      groundedComponentsByNet.set(rail, group)
    }
  }
  const switched = new Set<NetId>()
  for (const part of parts) {
    if (omitted.has(part.source_component_id)) continue
    const sw = identifySwitch(
      part.manufacturer_part_number ?? "",
      pins.get(part.source_component_id) ?? [],
    )
    if (
      !sw ||
      !grounds.has(sw.ground) ||
      sw.input === sw.output ||
      grounds.has(sw.input) ||
      grounds.has(sw.output)
    )
      continue
    switched.add(sw.output)
    const control = sw.limit ?? sw.ramp
    const pair = control ? groundedComponentsByNet.get(control) : undefined
    // A shared control pin cannot be modeled as a single setting component.
    const setting =
      control &&
      pinCount.get(control) === 2 &&
      pair?.length === 1 &&
      pair[0].ground === sw.ground
        ? pair[0].part
        : undefined
    capacitiveLoadCandidates.push({
      ...sw,
      device: part,
      setting,
      role: sw.limit ? "limit" : "ramp",
    })
  }
  for (const rail of groundedComponentsByNet.keys()) {
    if (
      !switched.has(rail) &&
      (hotPlug.has(rail) ||
        resolveRail(sourceNetsByNetId.get(rail))?.max_charging_current !==
          undefined)
    )
      capacitiveLoadCandidates.push({ input: rail, output: rail })
  }
  return {
    capacitiveLoadCandidates,
    groundedComponentsByNet,
    sourceNetsByNetId,
  }
}
