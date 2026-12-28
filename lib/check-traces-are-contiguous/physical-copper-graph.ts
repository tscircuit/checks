import type {
  AnyCircuitElement,
  PcbTrace,
  PcbTraceRoutePoint,
} from "circuit-json"
import {
  ConnectivityMap,
  findConnectedNetworks,
} from "circuit-json-to-connectivity-map"
import { getViaAndPourConnections } from "../util/get-via-and-pour-connections"

type Wire = Extract<PcbTraceRoutePoint, { route_type: "wire" }>

export function hasCopperTransition({ route }: PcbTrace) {
  return route.some((point, i) => {
    const prev = route[i - 1]
    return (
      point.route_type === "through_pad" ||
      (point.route_type === "wire" &&
        prev?.route_type === "wire" &&
        point.layer !== prev.layer)
    )
  })
}

// Compact routes omit the wire point at the pad or via. Extend only the
// adjacent stroke, using its width. No copper is drawn through the marker.
function legEnd(
  wire: Wire,
  marker: PcbTraceRoutePoint | undefined,
  entering: boolean,
) {
  if (!marker || marker.route_type === "wire") return
  if (marker.route_type === "via") {
    if (wire.layer === (entering ? marker.from_layer : marker.to_layer))
      return { ...wire, x: marker.x, y: marker.y }
  } else if (
    wire.layer === (entering ? marker.start_layer : marker.end_layer)
  ) {
    return { ...wire, ...(entering ? marker.start : marker.end) }
  }
}

function* wireRuns({ route }: PcbTrace) {
  for (let i = 0; i < route.length; i++) {
    const first = route[i]
    if (first.route_type !== "wire") continue
    const start = i
    const points = [first]
    while (i + 1 < route.length) {
      const next = route[i + 1]
      if (next.route_type !== "wire" || next.layer !== first.layer) break
      points.push(next)
      i++
    }
    const incoming = legEnd(first, route[start - 1], false)
    const outgoing = legEnd(points.at(-1)!, route[i + 1], true)
    if (incoming) points.unshift(incoming)
    if (outgoing) points.push(outgoing)
    // Ignore duplicate points without joining across the skipped run.
    if (points.some((p) => p.x !== first.x || p.y !== first.y))
      yield { start, end: i, points }
  }
}

/** Each run must reach the next through actual copper, possibly by way
 * of another trace. Split all traces before asking about any one path. */
export function buildPhysicalCopperGraph(circuit: AnyCircuitElement[]) {
  const copper: AnyCircuitElement[] = []
  const transitions = []
  for (const trace of circuit) {
    if (trace.type !== "pcb_trace") {
      copper.push(trace)
      continue
    }
    if (trace.route_thickness_mode === "interpolated") continue
    const vias = trace.route.filter((p) => p.route_type === "via")
    if (!vias.length && !hasCopperTransition(trace)) {
      copper.push(trace)
      continue
    }
    if (vias.length) copper.push({ ...trace, route: vias })
    let previous: { id: string; last: Wire; end: number } | undefined
    for (const { start, end, points } of wireRuns(trace)) {
      const id = `${trace.pcb_trace_id}:${start}`
      copper.push({ ...trace, pcb_trace_id: id, route: points })
      const marker = trace.route[start - 1]
      // Explicit vias have their own layer-span check.
      const through = marker?.route_type === "through_pad"
      const index = through ? start - 1 : start
      if (previous && previous.end === index - 1) {
        const a = through ? marker.start : previous.last
        const b = through ? marker.end : points[0]
        transitions.push({
          trace,
          index,
          center: { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 },
          from: previous.last.layer,
          to: points[0].layer,
          before: previous.id,
          after: id,
        })
      }
      previous = { id, end, last: points.at(-1)! }
    }
  }
  const contacts = getViaAndPourConnections(copper, { physicalOnly: true })
  const map = new ConnectivityMap(findConnectedNetworks(contacts))
  const routedIslands = new Set(
    copper
      .filter((e) => e.type === "pcb_trace")
      .map((t) => map.getNetConnectedToId(t.pcb_trace_id)),
  )
  return {
    map,
    routedIslands,
    breaks: transitions.filter((t) => !map.areIdsConnected(t.before, t.after)),
  }
}
