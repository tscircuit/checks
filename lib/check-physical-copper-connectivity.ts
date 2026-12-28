import type {
  AnyCircuitElement,
  PcbPortNotConnectedError,
  PcbTraceError,
} from "circuit-json"
import { getFullConnectivityMapFromCircuitJson } from "circuit-json-to-connectivity-map"
import { getPrimaryId } from "@tscircuit/circuit-json-util"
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

// Source declarations specify the intended net. Physical contact must never
// change that net membership, even if there is a short on the PCB.
function sourceNets(circuit: AnyCircuitElement[]) {
  const sources = circuit.filter((e) => e.type === "source_trace")
  const intent = getFullConnectivityMapFromCircuitJson(sources)
  const netFor = new Map<string, string>()
  for (const trace of sources) {
    const net = trace.connected_source_net_ids?.[0]
    if (!net || netFor.has(net)) continue
    const group = intent.getNetConnectedToId(net)
    if (group)
      for (const id of intent.getIdsConnectedToNet(group)) netFor.set(id, net)
  }
  return netFor
}

function getPortIslands(
  circuit: AnyCircuitElement[],
  graph: ReturnType<typeof buildPhysicalCopperGraph>,
) {
  const { map, routedIslands } = graph
  // Pads sharing a port ID may be on different islands. Only group a port
  // when its routed landings agree. Unrouted ports have a separate check.
  const landing = new Map<string, string | null>()
  for (const pad of circuit) {
    if (pad.type !== "pcb_smtpad" && pad.type !== "pcb_plated_hole") continue
    const id = pad.pcb_port_id
    const island = map.getNetConnectedToId(getPrimaryId(pad))
    if (!id || !island || !routedIslands.has(island)) continue
    if (landing.has(id) && landing.get(id) !== island) landing.set(id, null)
    else landing.set(id, island)
  }
  return landing
}

function checkBoard(circuit: AnyCircuitElement[]): CopperError[] {
  const traces = circuit.filter((e) => e.type === "pcb_trace")
  if (!traces.length) return []
  const netFor = sourceNets(circuit)
  const ports = Map.groupBy(
    circuit.filter((e) => e.type === "pcb_port"),
    (p) => netFor.get(p.source_port_id),
  )
  ports.delete(undefined)
  // A taper omitted by the fixed-width graph could join two islands.
  for (const trace of traces) {
    if (trace.route_thickness_mode === "interpolated")
      ports.delete(netFor.get(trace.source_trace_id ?? ""))
  }
  if (
    !traces.some(hasCopperTransition) &&
    ![...ports.values()].some((group) => group.length > 1)
  )
    return []

  const graph = buildPhysicalCopperGraph(circuit)
  const errors: CopperError[] = []
  const located = new Map<string, PcbTraceError>()
  for (const { trace, index, center, from, to } of graph.breaks) {
    const net = netFor.get(trace.source_trace_id ?? "")
    const name = net
      ? `Net [${getReadableNameForElementId(circuit, net)}]`
      : `Trace [${getReadableNameForTrace(circuit, trace.pcb_trace_id)}]`
    const error: PcbTraceError = {
      type: "pcb_trace_error",
      error_type: "pcb_trace_error",
      pcb_trace_error_id: `disconnected_copper_${trace.pcb_trace_id}_${index}`,
      pcb_trace_id: trace.pcb_trace_id,
      source_trace_id: trace.source_trace_id ?? `!${trace.pcb_trace_id}`,
      center,
      pcb_component_ids: [],
      pcb_port_ids: [],
      message: `${name} has disconnected copper at the ${from} to ${to} transition.`,
    }
    if (net) located.set(net, error)
    errors.push(error)
  }

  if (!ports.size) return errors
  const landing = getPortIslands(circuit, graph)
  for (const [net, members] of ports) {
    if (!net || members.length < 2) continue
    const routed = members.filter((p) => landing.get(p.pcb_port_id))
    const groups = Map.groupBy(routed, (p) => landing.get(p.pcb_port_id))
    if (groups.size < 2) continue
    const islands = [...groups.values()]
    const names = islands
      .map((group) =>
        group
          .map((p) => getReadableNameForPort(circuit, p.pcb_port_id))
          .join(", "),
      )
      .join(" | ")
    const components = routed
      .map((p) => p.pcb_component_id)
      .filter((id): id is string => !!id)
    const refs = {
      pcb_port_ids: islands.flat().map((p) => p.pcb_port_id),
      pcb_component_ids: [...new Set(components)],
    }
    // Enrich the located error instead of reporting the same fault twice.
    const error = located.get(net)
    if (error) {
      Object.assign(error, refs)
      error.message += ` Separate groups: ${names}.`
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

export function checkPhysicalCopperConnectivity(
  circuit: AnyCircuitElement[],
): CopperError[] {
  if (circuit.filter((e) => e.type === "pcb_board").length < 2)
    return checkBoard(circuit)
  const sources = circuit.filter((e) => e.type.startsWith("source_"))
  const boards = Map.groupBy(
    circuit.filter((e) => e.type.startsWith("pcb_")),
    getBoardOwnerResolver(circuit),
  )
  return [...boards.values()].flatMap((board) =>
    checkBoard([...sources, ...board]),
  )
}
