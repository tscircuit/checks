import type { AnyCircuitElement, PcbTrace } from "circuit-json"
import {
  ConnectivityMap,
  PcbConnectivityMap,
  findConnectedNetworks,
} from "circuit-json-to-connectivity-map"
import Flatbush from "flatbush"
import { getTouchingSmtPadConnections } from "./get-touching-smt-pad-connections"
import { getViaAndPourConnections } from "./get-via-and-pour-connections"
import { createTracePortLayerConnectivity } from "./trace-port-layer-connectivity"

type TraceSegmentBounds = {
  traceIndex: number
  segmentTrace: PcbTrace
  minX: number
  minY: number
  maxX: number
  maxY: number
}

/** Physical trace connectivity, including plated via barrels and copper pours. */
export function createIndexedPcbConnectivityMap(
  circuitJson: AnyCircuitElement[],
) {
  // Construct empty to avoid the dependency's all-pairs scan. Keep its exact
  // intersection predicate and query methods, including cross-net contacts.
  const map = new PcbConnectivityMap()
  map.circuitJson = circuitJson
  for (const element of circuitJson) {
    if (element.type === "pcb_trace") {
      map.traceIdToElm.set(element.pcb_trace_id, element)
    } else if (element.type === "pcb_port") {
      map.portIdToElm.set(element.pcb_port_id, element)
    }
  }
  const traces = [...map.traceIdToElm.values()]
  const boundsByLayer = new Map<string, TraceSegmentBounds[]>()
  for (const [traceIndex, trace] of traces.entries()) {
    for (let i = 0; i < trace.route.length - 1; i++) {
      const a = trace.route[i]
      const b = trace.route[i + 1]
      if (a.route_type === "through_pad" || b.route_type === "through_pad")
        continue
      if (
        (a.route_type === "via" || b.route_type === "via") &&
        a.x === b.x &&
        a.y === b.y
      )
        continue
      const startLayer = a.route_type === "wire" ? a.layer : a.to_layer
      const endLayer = b.route_type === "wire" ? b.layer : b.from_layer
      const wire =
        a.route_type === "wire" ? a : b.route_type === "wire" ? b : null
      if (!wire || startLayer !== endLayer) continue
      const startWire =
        a.route_type === "wire"
          ? a
          : {
              route_type: "wire" as const,
              x: a.x,
              y: a.y,
              width: wire.width,
              layer: startLayer,
            }
      const endWire =
        b.route_type === "wire"
          ? b
          : {
              route_type: "wire" as const,
              x: b.x,
              y: b.y,
              width: wire.width,
              layer: endLayer,
            }
      // Index individual segments so distant parts of a long trace do not
      // admit unrelated copper to the exact segment intersection predicate.
      // The predicate uses the first point's width for each segment.
      const radius = startWire.width / 2 + 1e-9
      const entries = boundsByLayer.get(startLayer) ?? []
      entries.push({
        traceIndex,
        segmentTrace: { ...trace, route: [startWire, endWire] },
        minX: Math.min(startWire.x, endWire.x) - radius,
        minY: Math.min(startWire.y, endWire.y) - radius,
        maxX: Math.max(startWire.x, endWire.x) + radius,
        maxY: Math.max(startWire.y, endWire.y) + radius,
      })
      boundsByLayer.set(startLayer, entries)
    }
  }
  const candidates = traces.map(() => new Set<number>())
  for (const bounds of boundsByLayer.values()) {
    const index = new Flatbush(bounds.length)
    for (const box of bounds) index.add(box.minX, box.minY, box.maxX, box.maxY)
    index.finish()
    for (const box of bounds) {
      for (const hit of index.search(box.minX, box.minY, box.maxX, box.maxY)) {
        const otherBox = bounds[hit]
        const other = otherBox.traceIndex
        const connected = candidates[box.traceIndex]
        if (
          other > box.traceIndex &&
          !connected.has(other) &&
          map._arePcbTracesConnected(box.segmentTrace, otherBox.segmentTrace)
        ) {
          connected.add(other)
        }
      }
    }
  }
  const connections: string[][] = []
  // Preserve the original pair order for stable net IDs and diagnostics.
  for (const [i, neighbors] of candidates.entries()) {
    for (const j of [...neighbors].sort((a, b) => a - b)) {
      connections.push([traces[i].pcb_trace_id, traces[j].pcb_trace_id])
    }
  }
  const traceIntersections = connections.slice()
  const layerConnectivity = createTracePortLayerConnectivity(circuitJson)
  const connectionsByPort = new Map<string, string[][]>()
  for (const trace of traces) {
    for (const point of trace.route) {
      if (point.route_type !== "wire") continue
      for (const portId of new Set([
        point.start_pcb_port_id,
        point.end_pcb_port_id,
      ])) {
        if (!portId || !map.portIdToElm.has(portId)) continue
        if (!layerConnectivity.canConnect(point, portId)) continue
        const entries = connectionsByPort.get(portId) ?? []
        entries.push(
          point.start_pcb_port_id === portId
            ? [portId, trace.pcb_trace_id]
            : [trace.pcb_trace_id, portId],
        )
        connectionsByPort.set(portId, entries)
      }
    }
  }
  for (const portId of map.portIdToElm.keys()) {
    for (const connection of connectionsByPort.get(portId) ?? [])
      connections.push(connection)
  }
  const copperContacts = [
    ...getViaAndPourConnections(circuitJson),
    ...getTouchingSmtPadConnections(circuitJson),
  ]
  connections.push(...copperContacts)
  map.connMap = new ConnectivityMap(findConnectedNetworks(connections))
  // Contiguity must prove pad contact independently of declared endpoint IDs.
  return Object.assign(map, {
    copperConnections: [...traceIntersections, ...copperContacts],
  })
}
