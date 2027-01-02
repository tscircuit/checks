import {
  getReadableNameForTrace,
  getReadableNameForPort,
  getReadableNameForElementId,
} from "lib/util/get-readable-names"
import { getTracePortLayerMismatches } from "./util/trace-port-layer-connectivity"
import { createIndexedPcbConnectivityMap } from "lib/util/create-indexed-pcb-connectivity-map"
import type {
  PcbPort,
  SourceTrace,
  AnyCircuitElement,
  PcbPortNotConnectedError,
  SourceNet,
} from "circuit-json"
import { addStartAndEndPortIdsIfMissing } from "./add-start-and-end-port-ids-if-missing"
import {
  findConnectedNetworks,
  getFullConnectivityMapFromCircuitJson,
  getSourcePortConnectivityMapFromCircuitJson,
  type PcbConnectivityMap,
  type ConnectivityMap,
} from "circuit-json-to-connectivity-map"
import { getCopperPourConnectivity } from "./copper-pour-connectivity/get-copper-pour-connectivity"

// A component may bridge distinct copper islands internally. Resolve only
// those explicit links, without changing the shared PCB map for other checks.
function getInternallyJoinedIslands(
  circuitJson: AnyCircuitElement[],
  ports: Map<string, PcbPort>,
  copper: ConnectivityMap,
) {
  const links: string[][] = []
  for (const element of circuitJson) {
    const groups =
      element.type === "source_component_internal_connection"
        ? [element.source_port_ids]
        : element.type === "source_component"
          ? element.internally_connected_source_port_ids
          : undefined
    for (const group of groups ?? []) {
      links.push(
        group.map((id) => {
          const port = ports.get(id)
          return (port && copper.getNetConnectedToId(port.pcb_port_id)) ?? id
        }),
      )
    }
  }
  const aliases = new Map<string, string>()
  for (const islands of Object.values(findConnectedNetworks(links))) {
    for (const island of islands) aliases.set(island, islands[0]!)
  }
  return aliases
}

function checkEachPcbPortConnectedToPcbTraces(
  circuitJson: AnyCircuitElement[],
  {
    connMap,
    pcbConnectivityMap,
  }: {
    connMap?: ConnectivityMap
    pcbConnectivityMap?: PcbConnectivityMap
  } = {},
): PcbPortNotConnectedError[] {
  addStartAndEndPortIdsIfMissing(circuitJson)
  const sourceTraces: SourceTrace[] = circuitJson.filter(
    (item) => item.type === "source_trace",
  ) as SourceTrace[]

  const pcbPorts: PcbPort[] = circuitJson.filter(
    (item) => item.type === "pcb_port",
  ) as PcbPort[]
  const sourceNets: SourceNet[] = circuitJson.filter(
    (item) => item.type === "source_net",
  ) as SourceNet[]

  const errors: PcbPortNotConnectedError[] = getTracePortLayerMismatches(
    circuitJson,
  ).map(({ trace, point, index, port, padLayers }) => ({
    type: "pcb_port_not_connected_error",
    error_type: "pcb_port_not_connected_error",
    pcb_port_not_connected_error_id: `missing_layer_connection_${trace.pcb_trace_id}_${index}_${port.pcb_port_id}`,
    pcb_port_ids: [port.pcb_port_id],
    pcb_component_ids: port.pcb_component_id ? [port.pcb_component_id] : [],
    center: { x: point.x, y: point.y },
    message: `Port [${getReadableNameForPort(circuitJson, port.pcb_port_id)}] on ${padLayers.join(", ")} is not connected to trace [${getReadableNameForTrace(circuitJson, trace.pcb_trace_id)}] on ${point.layer}: missing via connection.`,
  }))

  // Generate the connectivity map from the circuit
  const connectivityMap =
    connMap ?? getFullConnectivityMapFromCircuitJson(circuitJson)
  pcbConnectivityMap ??= createIndexedPcbConnectivityMap(circuitJson)
  let pourConnectivity: ReturnType<typeof getCopperPourConnectivity> | undefined
  const getPourConnectivity = () =>
    (pourConnectivity ??= getCopperPourConnectivity(
      circuitJson,
      connectivityMap,
    ))

  // Create a map from source_port_id to pcb_port for quick lookup
  const sourcePortToPcbPort = new Map<string, PcbPort>()
  for (const pcbPort of pcbPorts) {
    sourcePortToPcbPort.set(pcbPort.source_port_id, pcbPort)
  }

  const sourceNetNameById = new Map(
    sourceNets.map((sourceNet) => [sourceNet.source_net_id, sourceNet.name]),
  )

  // Only the schematic can join net IDs. Using the full map here would
  // also merge logically distinct nets that happen to touch on the PCB.
  let sourceMap: ConnectivityMap | undefined
  const attachedPortsByNet = new Map<
    string,
    { netId: string; ports: Set<PcbPort> }
  >()
  const collectPorts = (trace: SourceTrace, ports: PcbPort[]) => {
    const netId = trace.connected_source_net_ids[0]
    if (!netId) return
    sourceMap ??= getSourcePortConnectivityMapFromCircuitJson(circuitJson)
    // All net IDs on a source trace belong to the same logical network.
    const key = sourceMap.getNetConnectedToId(netId) ?? netId
    const group = attachedPortsByNet.get(key) ?? {
      netId,
      ports: new Set<PcbPort>(),
    }
    for (const port of ports) group.ports.add(port)
    attachedPortsByNet.set(key, group)
  }

  // Process each source trace
  for (const sourceTrace of sourceTraces) {
    const connectedSourcePortIds = sourceTrace.connected_source_port_ids

    if (
      connectedSourcePortIds.length === 1 &&
      sourceTrace.connected_source_net_ids.length > 0
    ) {
      const pcbPort = sourcePortToPcbPort.get(connectedSourcePortIds[0])
      if (!pcbPort) continue

      const connectedPcbTraces = pcbConnectivityMap.getAllTracesConnectedToPort(
        pcbPort.pcb_port_id,
      )

      // Unattributed routes can establish physical attachment. When the
      // island has named copper, it must include this port's intended net.
      const assignedTraces = connectedPcbTraces.filter(
        (trace) => trace.source_trace_id,
      )
      const reachesNet =
        assignedTraces.length === 0
          ? connectedPcbTraces.length > 0
          : assignedTraces.some((trace) =>
              connectivityMap.areIdsConnected(
                trace.pcb_trace_id,
                sourceTrace.source_trace_id,
              ),
            )
      if (reachesNet) {
        collectPorts(sourceTrace, [pcbPort])
      } else if (
        !getPourConnectivity().isPortConnectedToNet(
          pcbPort.pcb_port_id,
          sourceTrace.connected_source_net_ids,
        )
      ) {
        const connectedNetNames = sourceTrace.connected_source_net_ids
          .map((sourceNetId) => sourceNetNameById.get(sourceNetId))
          .filter((name): name is string => Boolean(name))
        const netDescription =
          connectedNetNames.length > 0
            ? `net [${connectedNetNames.join(", ")}]`
            : "its connected net"

        errors.push({
          type: "pcb_port_not_connected_error",
          message: `Port [${getReadableNameForPort(circuitJson, pcbPort.pcb_port_id)}] is not connected to ${netDescription} by a PCB trace.`,
          error_type: "pcb_port_not_connected_error",
          pcb_port_ids: [pcbPort.pcb_port_id],
          pcb_component_ids: pcbPort.pcb_component_id
            ? [pcbPort.pcb_component_id]
            : [],
          pcb_port_not_connected_error_id: `pcb_port_not_connected_error_trace_${sourceTrace.source_trace_id}`,
        })
      }

      continue
    }

    // Skip traces with less than 2 ports (nothing to connect)
    if (connectedSourcePortIds.length < 2) {
      continue
    }

    // Find corresponding PCB ports for all source ports in this trace
    const pcbPortsInTrace: PcbPort[] = []
    const missingPcbPorts: string[] = []

    for (const sourcePortId of connectedSourcePortIds) {
      const pcbPort = sourcePortToPcbPort.get(sourcePortId)
      if (pcbPort) {
        pcbPortsInTrace.push(pcbPort)
      } else {
        missingPcbPorts.push(sourcePortId)
      }
    }

    // Skip if we don't have at least 2 PCB ports to connect
    if (pcbPortsInTrace.length < 2) {
      continue
    }

    // Get the net ID for the first PCB port as reference
    const firstPcbPort = pcbPortsInTrace[0]
    const referenceNetId = connectivityMap.getNetConnectedToId(
      firstPcbPort.pcb_port_id,
    )

    const netElementIds = connectivityMap.getIdsConnectedToNet(referenceNetId!)
    const pcbTraceIds = netElementIds.filter((id) =>
      circuitJson.some(
        (element) =>
          element.type === "pcb_trace" &&
          (("pcb_trace_id" in element && element.pcb_trace_id === id) ||
            ("route_id" in element && element.route_id === id)),
      ),
    )

    if (pcbTraceIds.length > 0) {
      // Separate stubs can share a source trace without sharing copper.
      collectPorts(sourceTrace, pcbPortsInTrace)
    } else if (
      !getPourConnectivity().arePortsConnected(
        pcbPortsInTrace.map((port) => port.pcb_port_id),
      )
    ) {
      // Check if this is a trivial case (only 2 ports on same component)
      const uniqueComponentIds = new Set(
        pcbPortsInTrace.map((p) => p.pcb_component_id),
      )

      if (uniqueComponentIds.size > 1) {
        // Ports are on different components but no PCB traces connect them
        errors.push({
          type: "pcb_port_not_connected_error",
          message: `Ports [${pcbPortsInTrace.map((p) => getReadableNameForPort(circuitJson, p.pcb_port_id)).join(", ")}] are not connected together through the same net.`,
          error_type: "pcb_port_not_connected_error",
          pcb_port_ids: pcbPortsInTrace.map((p) => p.pcb_port_id),
          pcb_component_ids: pcbPortsInTrace
            .map((p) => p.pcb_component_id)
            .filter((id): id is string => id !== undefined),
          pcb_port_not_connected_error_id: `pcb_port_not_connected_error_trace_${sourceTrace.source_trace_id}`,
        })
      }
    }
  }

  const copper = pcbConnectivityMap.connMap
  let aliases: Map<string, string> | undefined
  for (const { netId, ports } of attachedPortsByNet.values()) {
    if (ports.size < 2) continue
    const portIds = Array.from(ports, (port) => port.pcb_port_id)
    if (
      copper.areAllIdsConnected(portIds) ||
      getPourConnectivity().arePortsConnected(portIds)
    )
      continue

    aliases ??= getInternallyJoinedIslands(
      circuitJson,
      sourcePortToPcbPort,
      copper,
    )
    const islands = new Map<string, PcbPort[]>()
    for (const port of ports) {
      const id =
        copper.getNetConnectedToId(port.pcb_port_id) ?? port.pcb_port_id
      const key = aliases.get(id) ?? id
      const group = islands.get(key) ?? []
      group.push(port)
      islands.set(key, group)
    }
    if (islands.size < 2) continue

    const description = Array.from(islands.values(), (group) =>
      group
        .map((port) => getReadableNameForPort(circuitJson, port.pcb_port_id))
        .join(", "),
    ).join(" | ")
    const name = sourceNetNameById.has(netId)
      ? getReadableNameForElementId(circuitJson, netId)
      : "unnamed net"
    errors.push({
      type: "pcb_port_not_connected_error",
      error_type: "pcb_port_not_connected_error",
      pcb_port_not_connected_error_id: `pcb_port_not_connected_error_net_${netId}`,
      pcb_port_ids: portIds,
      pcb_component_ids: [
        ...new Set(
          Array.from(ports, (port) => port.pcb_component_id).filter(
            (id) => id !== undefined,
          ),
        ),
      ],
      message: `Net [${name}] has disconnected PCB copper: ${description}.`,
    })
  }

  return errors
}

export { checkEachPcbPortConnectedToPcbTraces }
