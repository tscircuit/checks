import type {
  AnyCircuitElement,
  PcbPort,
  PcbPortNotConnectedError,
  PcbTraceError,
} from "circuit-json"
import {
  ConnectivityMap,
  findConnectedNetworks,
} from "circuit-json-to-connectivity-map"
import {
  buildPhysicalCopperGraph,
  hasCopperTransition,
} from "./check-traces-are-contiguous/physical-copper-graph"
import { getBoardOwnerResolver } from "./util/get-board-owner-resolver"
import {
  getReadableNameForElementId,
  getReadableNameForPort,
  getReadableNameForTrace,
} from "./util/get-readable-names"

type CopperError = PcbTraceError | PcbPortNotConnectedError

/** Use source declarations alone to determine intended membership. Including
 * PCB traces here would let an accidental short redefine the source nets. */
function sourceNetResolver(circuit: AnyCircuitElement[]) {
  const sources = circuit.filter((e) => e.type === "source_trace")
  const intent = new ConnectivityMap(
    findConnectedNetworks(
      sources.map((t) => [
        t.source_trace_id,
        ...(t.connected_source_port_ids ?? []),
        ...(t.connected_source_net_ids ?? []),
      ]),
    ),
  )
  const names = new Map<string, string>()
  for (const t of sources) {
    const group = intent.getNetConnectedToId(t.source_trace_id)
    const first = t.connected_source_net_ids?.[0]
    if (group && first && !names.has(group)) names.set(group, first)
  }
  return (id?: string) => {
    const group = id && intent.getNetConnectedToId(id)
    return group ? names.get(group) : undefined
  }
}

function getRoutedPortIslands(
  circuit: AnyCircuitElement[],
  graph: ReturnType<typeof buildPhysicalCopperGraph>,
) {
  // Distinct pads sharing a port ID are not a bridge between layers.
  const islandsByPort = new Map<string, Set<string>>()
  for (const pad of circuit) {
    if (
      (pad.type !== "pcb_smtpad" && pad.type !== "pcb_plated_hole") ||
      !pad.pcb_port_id
    )
      continue
    const island = graph.map.getNetConnectedToId(
      pad.type === "pcb_smtpad" ? pad.pcb_smtpad_id : pad.pcb_plated_hole_id,
    )
    if (!island || !graph.routedIslands.has(island)) continue
    const islands = islandsByPort.get(pad.pcb_port_id) ?? new Set<string>()
    islands.add(island)
    islandsByPort.set(pad.pcb_port_id, islands)
  }
  return islandsByPort
}

function checkBoard(circuit: AnyCircuitElement[]): CopperError[] {
  const traces = circuit.filter((e) => e.type === "pcb_trace")
  if (!traces.length) return []
  const netFor = sourceNetResolver(circuit)
  const required = new Map<string, PcbPort[]>()
  for (const port of circuit) {
    if (port.type !== "pcb_port") continue
    const net = netFor(port.source_port_id)
    if (!net) continue
    const members = required.get(net) ?? []
    members.push(port)
    required.set(net, members)
  }
  // The graph models constant-width strokes. An unmodeled taper may
  // legitimately join islands that appear separate without it.
  for (const trace of traces) {
    if (trace.route_thickness_mode !== "interpolated") continue
    const net = netFor(trace.source_trace_id)
    if (net) required.delete(net)
  }
  if (
    !traces.some(hasCopperTransition) &&
    ![...required.values()].some((ports) => ports.length > 1)
  )
    return []
  const graph = buildPhysicalCopperGraph(circuit)
  const islandsByPort = getRoutedPortIslands(circuit, graph)
  const errors: CopperError[] = []
  const reported = new Map<string, PcbTraceError>()
  for (const { trace, index, from, to, center } of graph.breaks) {
    const net = netFor(trace.source_trace_id)
    const label = net
      ? `Net [${getReadableNameForElementId(circuit, net)}]`
      : `Trace [${getReadableNameForTrace(circuit, trace.pcb_trace_id)}]`
    const error: PcbTraceError = {
      type: "pcb_trace_error",
      error_type: "pcb_trace_error",
      pcb_trace_error_id: `disconnected_copper_${trace.pcb_trace_id}_${index}`,
      pcb_trace_id: trace.pcb_trace_id,
      source_trace_id: trace.source_trace_id ?? `!${trace.pcb_trace_id}`,
      center,
      pcb_port_ids: [],
      pcb_component_ids: [],
      message: `${label} has disconnected copper at the ${from} to ${to} transition.`,
    }
    if (net) reported.set(net, error)
    errors.push(error)
  }

  for (const [net, members] of required) {
    if (members.length < 2) continue
    const groups = new Map<string, PcbPort[]>()
    for (const port of members) {
      const islands = islandsByPort.get(port.pcb_port_id)
      // A port without any routed copper already has a missing-port check.
      // If it has several landings, don't assign one island arbitrarily.
      if (islands?.size !== 1) continue
      const [island] = islands
      const group = groups.get(island) ?? []
      group.push(port)
      groups.set(island, group)
    }
    if (groups.size < 2) continue
    const islands = [...groups.values()]
    const terminals = islands.flat()
    const names = islands
      .map((group) =>
        group
          .map((p) => getReadableNameForPort(circuit, p.pcb_port_id))
          .join(", "),
      )
      .join(" | ")
    const refs = {
      pcb_port_ids: terminals.map((p) => p.pcb_port_id),
      pcb_component_ids: [
        ...new Set(
          terminals.flatMap((p) =>
            p.pcb_component_id ? [p.pcb_component_id] : [],
          ),
        ),
      ],
    }
    // Prefer a located break over a second net-wide report of the same fault.
    const located = reported.get(net)
    if (located) {
      Object.assign(located, refs)
      located.message += ` Separate groups: ${names}.`
      continue
    }
    errors.push({
      type: "pcb_port_not_connected_error",
      error_type: "pcb_port_not_connected_error",
      pcb_port_not_connected_error_id: `disconnected_copper_${net}`,
      ...refs,
      message: `Net [${getReadableNameForElementId(circuit, net)}] has disconnected PCB copper: ${names}.`,
    })
  }
  return errors
}

/** Check single-layer runs and routed named-net islands using physical
 * copper contact, independently of declared endpoint and via owner IDs. */
export function checkPhysicalCopperConnectivity(
  circuit: AnyCircuitElement[],
): CopperError[] {
  const boards = circuit.filter((e) => e.type === "pcb_board")
  if (boards.length < 2) return checkBoard(circuit)
  const owner = getBoardOwnerResolver(circuit)
  const groups = new Map<string | undefined, AnyCircuitElement[]>()
  const logical = circuit.filter((e) => e.type.startsWith("source_"))
  for (const element of circuit) {
    if (!element.type.startsWith("pcb_")) continue
    const id = owner(element)
    const group = groups.get(id) ?? []
    group.push(element)
    groups.set(id, group)
  }
  return [...groups.values()].flatMap((group) =>
    checkBoard([...logical, ...group]),
  )
}
