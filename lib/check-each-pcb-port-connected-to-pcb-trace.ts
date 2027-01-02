import type {
  AnyCircuitElement,
  PcbPort,
  PcbPortNotConnectedError,
  SourceNet,
  SourceTrace,
} from "circuit-json"
import {
  type ConnectivityMap,
  type PcbConnectivityMap,
  getFullConnectivityMapFromCircuitJson,
} from "circuit-json-to-connectivity-map"
import { createIndexedPcbConnectivityMap } from "lib/util/create-indexed-pcb-connectivity-map"
import { getReadableNameForTrace } from "lib/util/get-readable-names"
import { addStartAndEndPortIdsIfMissing } from "./add-start-and-end-port-ids-if-missing"
import { getCopperPourConnectivity } from "./copper-pour-connectivity/get-copper-pour-connectivity"
import { getReadableNameForPort } from "./util/get-readable-names"
import { getTracePortLayerMismatches } from "./util/trace-port-layer-connectivity"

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
  const internalPortBridgeGroups = new Map<string, Set<string>>()
  for (const element of circuitJson) {
    if (
      element.type !== "source_component" ||
      !("internally_connected_source_port_ids" in element) ||
      !Array.isArray(element.internally_connected_source_port_ids)
    ) {
      continue
    }
    for (const group of element.internally_connected_source_port_ids) {
      if (!Array.isArray(group) || group.length < 2) continue
      const pcbPortIds = group
        .map((spId) => sourcePortToPcbPort.get(spId)?.pcb_port_id)
        .filter((id): id is string => Boolean(id))
      if (pcbPortIds.length < 2) continue
      const mergedGroup = new Set<string>(pcbPortIds)
      for (const portId of pcbPortIds) {
        const existing = internalPortBridgeGroups.get(portId)
        if (existing) {
          for (const member of existing) mergedGroup.add(member)
        }
      }
      for (const member of mergedGroup) {
        internalPortBridgeGroups.set(member, mergedGroup)
      }
    }
  }

  const arePortsPhysicallyConnected = (a: PcbPort, b: PcbPort): boolean => {
    if (a.pcb_port_id === b.pcb_port_id) return true
    if (internalPortBridgeGroups.get(a.pcb_port_id)?.has(b.pcb_port_id)) {
      return true
    }
    if (
      pcbConnectivityMap.connMap?.areIdsConnected(a.pcb_port_id, b.pcb_port_id)
    ) {
      return true
    }
    return getPourConnectivity().arePortsConnected([
      a.pcb_port_id,
      b.pcb_port_id,
    ])
  }

  const partitionPortsIntoIslands = (ports: PcbPort[]): PcbPort[][] => {
    const visited = new Set<string>()
    const islands: PcbPort[][] = []
    for (const startPort of ports) {
      if (visited.has(startPort.pcb_port_id)) continue
      const island: PcbPort[] = []
      const queue: PcbPort[] = [startPort]
      visited.add(startPort.pcb_port_id)
      while (queue.length > 0) {
        const cur = queue.shift()!
        island.push(cur)
        for (const other of ports) {
          if (visited.has(other.pcb_port_id)) continue
          if (arePortsPhysicallyConnected(cur, other)) {
            visited.add(other.pcb_port_id)
            queue.push(other)
          }
        }
      }
      islands.push(island)
    }
    return islands
  }

  const reportedDisconnectedPortIds = new Set<string>()
  const pcbPortsBySourceNetId = new Map<string, Map<string, PcbPort>>()
  const registerPortForNet = (sourceNetId: string, pcbPort: PcbPort) => {
    let ports = pcbPortsBySourceNetId.get(sourceNetId)
    if (!ports) {
      ports = new Map<string, PcbPort>()
      pcbPortsBySourceNetId.set(sourceNetId, ports)
    }
    ports.set(pcbPort.pcb_port_id, pcbPort)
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
      for (const sourceNetId of sourceTrace.connected_source_net_ids) {
        registerPortForNet(sourceNetId, pcbPort)
      }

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
      if (
        !reachesNet &&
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

        reportedDisconnectedPortIds.add(pcbPort.pcb_port_id)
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
        for (const sourceNetId of sourceTrace.connected_source_net_ids) {
          registerPortForNet(sourceNetId, pcbPort)
        }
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

    if (
      pcbTraceIds.length === 0 &&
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
        for (const p of pcbPortsInTrace) {
          reportedDisconnectedPortIds.add(p.pcb_port_id)
        }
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
    } else if (
      sourceTrace.connected_source_net_ids.length === 0 &&
      pcbTraceIds.length > 0
    ) {
      const candidatePorts = pcbPortsInTrace.filter(
        (p) => !reportedDisconnectedPortIds.has(p.pcb_port_id),
      )
      const uniqueComponentIds = new Set(
        candidatePorts
          .map((p) => p.pcb_component_id)
          .filter((id): id is string => Boolean(id)),
      )
      if (candidatePorts.length >= 2 && uniqueComponentIds.size > 1) {
        const islands = partitionPortsIntoIslands(candidatePorts)
        if (islands.length > 1) {
          for (const p of candidatePorts) {
            reportedDisconnectedPortIds.add(p.pcb_port_id)
          }
          errors.push({
            type: "pcb_port_not_connected_error",
            message: `Ports [${candidatePorts.map((p) => getReadableNameForPort(circuitJson, p.pcb_port_id)).join(", ")}] are not physically connected together (${islands.length} disconnected copper islands).`,
            error_type: "pcb_port_not_connected_error",
            pcb_port_ids: candidatePorts.map((p) => p.pcb_port_id),
            pcb_component_ids: [...uniqueComponentIds],
            pcb_port_not_connected_error_id: `pcb_port_not_connected_error_trace_${sourceTrace.source_trace_id}`,
          })
        }
      }
    }
  }

  // Verify net-wide physical copper continuity across ports connected to the same source_net.
  // Catches open nets where multiple pins each have a separate stub (e.g. ending in disconnected vias)
  // that satisfy single-port trace attachment without physically joining each other.
  for (const [sourceNetId, portMap] of pcbPortsBySourceNetId) {
    const candidatePorts = [...portMap.values()].filter(
      (p) => !reportedDisconnectedPortIds.has(p.pcb_port_id),
    )
    if (candidatePorts.length < 2) continue

    const uniqueComponentIds = new Set(
      candidatePorts
        .map((p) => p.pcb_component_id)
        .filter((id): id is string => Boolean(id)),
    )
    if (uniqueComponentIds.size < 2) continue

    const islands = partitionPortsIntoIslands(candidatePorts)

    if (islands.length > 1) {
      const netName = sourceNetNameById.get(sourceNetId)
      const islandSummary = islands
        .map((island) =>
          island
            .map((p) => getReadableNameForPort(circuitJson, p.pcb_port_id))
            .join(", "),
        )
        .join(" | ")
      const netLabel = netName ? `Net [${netName}]` : "Net"
      const portIds = candidatePorts.map((p) => p.pcb_port_id)
      const compIds = [
        ...new Set(
          candidatePorts
            .map((p) => p.pcb_component_id)
            .filter((id): id is string => Boolean(id)),
        ),
      ]
      errors.push({
        type: "pcb_port_not_connected_error",
        error_type: "pcb_port_not_connected_error",
        pcb_port_not_connected_error_id: `pcb_port_not_connected_error_net_${sourceNetId}`,
        pcb_port_ids: portIds,
        pcb_component_ids: compIds,
        message: `${netLabel} has disconnected PCB copper: ${islandSummary}.`,
      })
    }
  }

  return errors
}

export { checkEachPcbPortConnectedToPcbTraces }
