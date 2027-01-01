import {
  getReadableNameForElementId,
  getReadableNameForPort,
  getReadableNameForTrace,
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
  getFullConnectivityMapFromCircuitJson,
  type PcbConnectivityMap,
  type ConnectivityMap,
} from "circuit-json-to-connectivity-map"
import { getCopperPourConnectivity } from "./copper-pour-connectivity/get-copper-pour-connectivity"

function checkEachPcbPortConnectedToPcbTraces(
  circuitJson: AnyCircuitElement[],
  {
    connMap,
    pcbConnectivityMap,
    pourConnectivity,
  }: {
    connMap?: ConnectivityMap
    pcbConnectivityMap?: PcbConnectivityMap
    pourConnectivity?: ReturnType<typeof getCopperPourConnectivity>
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

  // A pin can be named by both a port-to-net trace and a trace to a via.
  // Check it once, before either form can pass on local attachment alone.
  let splitPorts: Map<string, "main" | "disconnected"> | undefined
  if (
    circuitJson.filter((e) => e.type === "pcb_copper_pour" && e.source_net_id)
      .length > 1
  ) {
    const netByPort = new Map<string, string>()
    for (const trace of sourceTraces) {
      const netId = trace.connected_source_net_ids?.[0]
      if (!netId) continue
      for (const sourceId of trace.connected_source_port_ids) {
        const port = sourcePortToPcbPort.get(sourceId)
        if (port) netByPort.set(port.pcb_port_id, netId)
      }
    }
    splitPorts = getPourConnectivity().getSplitPourPorts(netByPort)
    for (const port of pcbPorts) {
      const id = port.pcb_port_id
      if (splitPorts.get(id) !== "disconnected") continue
      const name = getReadableNameForPort(circuitJson, id)
      const net = getReadableNameForElementId(circuitJson, netByPort.get(id)!)
      errors.push({
        type: "pcb_port_not_connected_error",
        error_type: "pcb_port_not_connected_error",
        pcb_port_not_connected_error_id: `disconnected_pour_${id}`,
        pcb_port_ids: [id],
        pcb_component_ids: port.pcb_component_id ? [port.pcb_component_id] : [],
        subcircuit_id: port.subcircuit_id,
        message: `Port [${name}] is on a disconnected copper pour for net [${net}].`,
      })
    }
  }

  // Process each source trace
  for (const sourceTrace of sourceTraces) {
    const connectedSourcePortIds = sourceTrace.connected_source_port_ids

    if (
      connectedSourcePortIds.length === 1 &&
      sourceTrace.connected_source_net_ids.length > 0
    ) {
      const pcbPort = sourcePortToPcbPort.get(connectedSourcePortIds[0])
      if (!pcbPort || splitPorts?.has(pcbPort.pcb_port_id)) continue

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

  return errors
}

export { checkEachPcbPortConnectedToPcbTraces }
