import type {
  AnyCircuitElement,
  PcbTrace,
  PcbTraceRoutePoint,
} from "circuit-json"
import {
  ConnectivityMap,
  findConnectedNetworks,
} from "circuit-json-to-connectivity-map"
import { getPhysicalCopperConnections } from "../util/get-via-and-pour-connections"

type Wire = Extract<PcbTraceRoutePoint, { route_type: "wire" }>
type Transition = {
  trace: PcbTrace
  index: number
  center: { x: number; y: number }
  from: string
  to: string
  before: string
  after: string
}

// A compact leg runs up to the entrance or away from the exit. The marker
// itself draws no copper between those points. Use the adjacent wire width.
function legEnd(
  wire: Wire,
  marker: PcbTraceRoutePoint | undefined,
  entering: boolean,
): Wire | undefined {
  if (!marker || marker.route_type === "wire") return
  if (marker.route_type === "via") {
    if (wire.layer !== (entering ? marker.from_layer : marker.to_layer)) return
    return { ...wire, x: marker.x, y: marker.y }
  }
  if (wire.layer !== (entering ? marker.start_layer : marker.end_layer)) return
  return { ...wire, ...(entering ? marker.start : marker.end) }
}

export function hasCopperTransition(trace: PcbTrace) {
  return trace.route.some((point, i) => {
    const prev = trace.route[i - 1]
    return (
      point.route_type === "through_pad" ||
      (point.route_type === "wire" &&
        prev?.route_type === "wire" &&
        point.layer !== prev.layer)
    )
  })
}

/** Give every continuous single-layer run a separate identity. All routes
 * must be split before testing any one of them: a second broken route must
 * never act as an alternate path. Keep the input circuit untouched. */
export function buildPhysicalCopperGraph(circuit: AnyCircuitElement[]) {
  const copper: AnyCircuitElement[] = []
  const transitions: Transition[] = []
  const runs: string[] = []
  for (const trace of circuit) {
    if (trace.type !== "pcb_trace") {
      copper.push(trace)
      continue
    }
    if (trace.route_thickness_mode === "interpolated") continue
    const route = trace.route
    // Preserve route-only vias for the shared barrel geometry resolver.
    const vias = route.filter((p) => p.route_type === "via")
    if (vias.length) copper.push({ ...trace, route: vias })
    let previousRun: string | undefined
    for (let i = 0; i < route.length; i++) {
      const first = route[i]
      if (first.route_type !== "wire") continue
      const start = i
      const left = legEnd(first, route[i - 1], false)
      const points: Wire[] = left ? [left, first] : [first]
      while (i + 1 < route.length) {
        const next = route[i + 1]
        if (next.route_type !== "wire" || next.layer !== first.layer) break
        points.push(next)
        i++
      }
      const right = legEnd(points.at(-1)!, route[i + 1], true)
      if (right) points.push(right)
      // A duplicated coordinate is not a stroke or a flashed pad.
      const hasStroke = points.some(
        (p, j) => j > 0 && (p.x !== points[j - 1].x || p.y !== points[j - 1].y),
      )
      const id = `run:${runs.length}`
      const marker = route[start - 1]
      const prev =
        marker?.route_type === "through_pad" ? route[start - 2] : marker
      if (hasStroke && previousRun && prev?.route_type === "wire") {
        const through = marker.route_type === "through_pad"
        const a = through ? marker.start : prev
        const b = through ? marker.end : first
        transitions.push({
          trace,
          index: through ? start - 1 : start,
          center: { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 },
          from: prev.layer,
          to: first.layer,
          before: previousRun,
          after: id,
        })
      }
      previousRun = hasStroke ? id : undefined
      if (!hasStroke) continue
      runs.push(id)
      copper.push({ ...trace, pcb_trace_id: id, route: points })
    }
  }
  const contacts = getPhysicalCopperConnections(copper)
  const map = new ConnectivityMap(findConnectedNetworks(contacts))
  const routedIslands = new Set(
    runs
      .map((id) => map.getNetConnectedToId(id))
      .filter((id) => id !== undefined),
  )
  return {
    map,
    routedIslands,
    breaks: transitions.filter((t) => !map.areIdsConnected(t.before, t.after)),
  }
}
