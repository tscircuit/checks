import type { AnyCircuitElement, PcbTrace, PcbTraceError } from "circuit-json"
import { getPrimaryId } from "@tscircuit/circuit-json-util"
import {
  ConnectivityMap,
  findConnectedNetworks,
} from "circuit-json-to-connectivity-map"
import { getBoardOwnerResolver } from "../util/get-board-owner-resolver"
import {
  getReadableNameForElementId,
  getReadableNameForPort,
  getReadableNameForTrace,
} from "../util/get-readable-names"
import { getViaAndPourConnections } from "../util/get-via-and-pour-connections"

// A through_pad draws the approach and exit strokes, but no copper between
// them. Give those sections independent IDs so a trace cannot prove itself.
function splitAtThroughPads(trace: PcbTrace) {
  const sections: PcbTrace[] = []
  const transitions = []
  let section: PcbTrace = { ...trace, route: [] }
  sections.push(section)
  for (const [index, point] of trace.route.entries()) {
    if (point.route_type !== "through_pad") {
      section.route.push(point)
      continue
    }
    const incoming = trace.route[index - 1]
    const outgoing = trace.route[index + 1]
    const before = section.pcb_trace_id
    const after = `${trace.pcb_trace_id}:${index}`
    if (incoming?.route_type === "wire" && incoming.layer === point.start_layer)
      section.route.push({ ...incoming, ...point.start })
    section = { ...trace, pcb_trace_id: after, route: [] }
    sections.push(section)
    if (outgoing?.route_type === "wire" && outgoing.layer === point.end_layer)
      section.route.push({ ...outgoing, ...point.end })
    if (incoming?.route_type === "wire" && outgoing?.route_type === "wire")
      transitions.push({ trace, index, point, before, after })
  }
  return { sections, transitions }
}

type Transition = ReturnType<typeof splitAtThroughPads>["transitions"][number]

function throughPadError(
  { trace, index, point, before, after }: Transition,
  {
    circuitJson,
    connMap,
    physical,
  }: {
    circuitJson: AnyCircuitElement[]
    connMap: ConnectivityMap
    physical: ConnectivityMap
  },
): PcbTraceError {
  const netId = connMap.getNetConnectedToId(trace.pcb_trace_id)
  const members = new Set(netId ? connMap.getIdsConnectedToNet(netId) : [])
  const net = circuitJson.find(
    (e) => e.type === "source_net" && members.has(e.source_net_id),
  )
  const label =
    net?.type === "source_net"
      ? `Net [${getReadableNameForElementId(circuitJson, net.source_net_id)}]`
      : `Trace [${getReadableNameForTrace(circuitJson, trace.pcb_trace_id)}]`
  const componentIds = new Set<string>()
  const groups = [before, after].map((section) => {
    const ports = new Set<string>()
    for (const pad of circuitJson) {
      if (pad.type !== "pcb_smtpad" && pad.type !== "pcb_plated_hole") continue
      if (!pad.pcb_port_id || !members.has(pad.pcb_port_id)) continue
      if (!physical.areIdsConnected(section, getPrimaryId(pad))) continue
      ports.add(pad.pcb_port_id)
      if (pad.pcb_component_id) componentIds.add(pad.pcb_component_id)
    }
    return [...ports]
  })
  const names = groups.map((group) =>
    group.map((id) => getReadableNameForPort(circuitJson, id)).join(", "),
  )
  const details = names.every(Boolean)
    ? ` Separate groups: ${names.join(" | ")}.`
    : ""
  return {
    type: "pcb_trace_error",
    error_type: "pcb_trace_error",
    pcb_trace_error_id: `disconnected_copper_${trace.pcb_trace_id}_${index}`,
    pcb_trace_id: trace.pcb_trace_id,
    source_trace_id: trace.source_trace_id ?? `!${trace.pcb_trace_id}`,
    center: {
      x: (point.start.x + point.end.x) / 2,
      y: (point.start.y + point.end.y) / 2,
    },
    pcb_port_ids: [...new Set(groups.flat())],
    pcb_component_ids: [...componentIds],
    message: `${label} has disconnected copper at the ${point.start_layer} to ${point.end_layer} transition.${details}`,
  }
}

export function checkThroughPadConnections(
  circuitJson: AnyCircuitElement[],
  {
    pcbTraces,
    getFullConnectivityMap,
  }: { pcbTraces: PcbTrace[]; getFullConnectivityMap: () => ConnectivityMap },
): PcbTraceError[] {
  const affected = new Set(
    pcbTraces.filter(
      (trace) =>
        trace.route_thickness_mode !== "interpolated" &&
        trace.route.some((point) => point.route_type === "through_pad"),
    ),
  )
  if (!affected.size) return []

  const connMap = getFullConnectivityMap()
  const netIds = new Set(
    [...affected].map((trace) =>
      connMap.getNetConnectedToId(trace.pcb_trace_id),
    ),
  )
  const copper: AnyCircuitElement[] = []
  const transitions: Transition[] = []
  for (const element of circuitJson) {
    if (element.type === "pcb_trace" && affected.has(element)) {
      const split = splitAtThroughPads(element)
      copper.push(...split.sections)
      transitions.push(...split.transitions)
      continue
    }
    // Net membership limits the search, but never proves contact.
    if (
      element.type === "pcb_trace" ||
      element.type === "pcb_copper_pour" ||
      element.type === "pcb_via" ||
      element.type === "pcb_plated_hole" ||
      element.type === "pcb_smtpad"
    ) {
      const id =
        element.type === "pcb_copper_pour"
          ? element.source_net_id
          : getPrimaryId(element)
      const netId = id && connMap.getNetConnectedToId(id)
      if (netId && !netIds.has(netId) && !netIds.has(undefined)) continue
    } else if (element.type !== "pcb_component" && element.type !== "pcb_board")
      continue
    copper.push(element)
  }
  const boards =
    copper.filter((e) => e.type === "pcb_board").length > 1
      ? [...Map.groupBy(copper, getBoardOwnerResolver(circuitJson)).values()]
      : [copper]
  const contacts = boards.flatMap((board) =>
    getViaAndPourConnections(board, { physicalOnly: true }),
  )
  const physical = new ConnectivityMap(findConnectedNetworks(contacts))
  return transitions
    .filter(({ before, after }) => !physical.areIdsConnected(before, after))
    .map((transition) =>
      throughPadError(transition, { circuitJson, connMap, physical }),
    )
}
