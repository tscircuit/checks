import type {
  AnyCircuitElement,
  SourceComponentBase,
  SourcePort,
  SourceSimpleCapacitor,
} from "circuit-json"
import { getSourcePortConnectivityMapFromCircuitJson } from "circuit-json-to-connectivity-map"

type SourcePortId = SourcePort["source_port_id"]
type SourceComponentId = SourceComponentBase["source_component_id"]
// Connectivity-map keys are opaque equivalence-class names, not component IDs.
type SourceConnectivityKey = string

export interface FirmwareCheckContext {
  circuitJson: AnyCircuitElement[]
  sourcePorts: SourcePort[]
  portsByComponent: Map<SourceComponentId, SourcePort[]>
  portsByNet: Map<SourceConnectivityKey, SourcePort[]>
  netByPort: Map<SourcePortId, SourceConnectivityKey>
  groundNets: Set<SourceConnectivityKey>
  powerNets: Set<SourceConnectivityKey>
  capacitorNets: Map<SourceConnectivityKey, SourceSimpleCapacitor[]>
}

export function createFirmwareCheckContext(
  circuitJson: AnyCircuitElement[],
): FirmwareCheckContext {
  const connectivity = getSourcePortConnectivityMapFromCircuitJson(circuitJson)
  const ctx: FirmwareCheckContext = {
    circuitJson,
    sourcePorts: [],
    portsByComponent: new Map(),
    portsByNet: new Map(),
    netByPort: new Map(),
    groundNets: new Set(),
    powerNets: new Set(),
    capacitorNets: new Map(),
  }
  const unpopulatedComponents = new Set<SourceComponentId>()
  for (const elm of circuitJson) {
    if (
      (elm.type === "source_component" || elm.type === "pcb_component") &&
      elm.do_not_place
    )
      unpopulatedComponents.add(elm.source_component_id)
  }
  for (const elm of circuitJson) {
    if (elm.type === "source_net") {
      const net = connectivity.getNetConnectedToId(elm.source_net_id)
      if (net !== undefined && elm.is_ground) ctx.groundNets.add(net)
      if (net !== undefined && elm.is_power) ctx.powerNets.add(net)
    }
    if (
      elm.type !== "source_port" ||
      (elm.source_component_id &&
        unpopulatedComponents.has(elm.source_component_id))
    )
      continue
    ctx.sourcePorts.push(elm)
    if (elm.source_component_id) {
      const ports = ctx.portsByComponent.get(elm.source_component_id) ?? []
      ports.push(elm)
      ctx.portsByComponent.set(elm.source_component_id, ports)
    }
    const net = connectivity.getNetConnectedToId(elm.source_port_id)
    if (net === undefined) continue
    ctx.netByPort.set(elm.source_port_id, net)
    const ports = ctx.portsByNet.get(net) ?? []
    ports.push(elm)
    ctx.portsByNet.set(net, ports)
    if (elm.provides_ground || elm.requires_ground) ctx.groundNets.add(net)
    if (
      elm.provides_power ||
      (elm.provides_voltage !== undefined && elm.provides_voltage > 0)
    )
      ctx.powerNets.add(net)
  }
  for (const elm of circuitJson) {
    if (
      elm.type !== "source_component" ||
      elm.ftype !== "simple_capacitor" ||
      unpopulatedComponents.has(elm.source_component_id)
    )
      continue
    const ports = ctx.portsByComponent.get(elm.source_component_id) ?? []
    for (const net of new Set(
      ports.flatMap((port) => {
        const net = ctx.netByPort.get(port.source_port_id)
        return net === undefined ? [] : [net]
      }),
    )) {
      const capacitors = ctx.capacitorNets.get(net) ?? []
      capacitors.push(elm)
      ctx.capacitorNets.set(net, capacitors)
    }
  }
  return ctx
}

export function findLocalFirmwarePort(
  { sourcePort, pinName }: { sourcePort: SourcePort; pinName: string },
  ctx: FirmwareCheckContext,
): SourcePort | undefined {
  if (!sourcePort.source_component_id) return undefined
  const matches = (
    ctx.portsByComponent.get(sourcePort.source_component_id) ?? []
  ).filter(
    (port) =>
      port.name === pinName ||
      port.port_hints?.includes(pinName) ||
      (port.pin_number !== undefined &&
        (String(port.pin_number) === pinName ||
          `pin${port.pin_number}` === pinName)),
  )
  return matches.length === 1 ? matches[0] : undefined
}
