import { Point, Segment } from "@flatten-js/core"
import type {
  AnyCircuitElement,
  PcbPort,
  PcbTrace,
  SourceBus,
} from "circuit-json"

const key = (p: { x: number; y: number }) =>
  `${Math.round(p.x * 1e6)},${Math.round(p.y * 1e6)}`
const distance = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y)

// Split the routed centerlines at intersections (including both ends of
// collinear overlaps). A shared edge belongs to the copper tree only once.
function lengths(ports: PcbPort[], traces: PcbTrace[]) {
  const segments: Segment[] = []
  const layer = ports[0]?.layers[0]
  if (
    !layer ||
    ports.some((p) => p.layers.length !== 1 || p.layers[0] !== layer)
  )
    return
  for (const trace of traces) {
    let prev: Point | undefined
    for (const p of trace.route) {
      if (
        p.route_type !== "wire" ||
        p.layer !== layer ||
        !(p.width > 0) ||
        !Number.isFinite(p.x + p.y)
      )
        return
      const point = new Point(p.x, p.y)
      if (prev && !prev.equalTo(point)) segments.push(new Segment(prev, point))
      prev = point
    }
  }
  const graph = new Map<string, Map<string, number>>()
  const link = (a: Point, b: Point) => {
    if (!graph.has(key(a))) graph.set(key(a), new Map())
    graph.get(key(a))!.set(key(b), distance(a, b))
  }
  const pads = ports.map((p) => new Point(p.x, p.y))
  for (const segment of segments) {
    const points = [
      segment.start,
      segment.end,
      ...pads.filter((p) => segment.contains(p)),
    ]
    for (const other of segments)
      if (other !== segment) points.push(...segment.intersect(other))
    points.sort(
      (a, b) => distance(a, segment.start) - distance(b, segment.start),
    )
    for (let i = 1; i < points.length; i++) {
      const a = points[i - 1]!,
        b = points[i]!
      if (key(a) === key(b)) continue
      link(a, b)
      link(b, a)
    }
  }
  // Dijkstra from the receiver gives both shortest contact paths even
  // when a tie crosses the run again. Flag ambiguous loops separately.
  const root = key(ports[2]!)
  const distances = new Map([[root, 0]])
  const pending = new Set([root])
  while (pending.size) {
    let node = ""
    let best = Infinity
    for (const candidate of pending) {
      const d = distances.get(candidate)!
      if (d < best) {
        node = candidate
        best = d
      }
    }
    pending.delete(node)
    for (const [next, length] of graph.get(node) ?? []) {
      const d = best + length
      if (d >= (distances.get(next) ?? Infinity)) continue
      distances.set(next, d)
      pending.add(next)
    }
  }
  if (
    distances.size !== graph.size ||
    ports.some((p) => !distances.has(key(p)))
  )
    return
  const edges =
    [...graph.values()].reduce((sum, neighbors) => sum + neighbors.size, 0) / 2
  return {
    lengths: ports.slice(0, 2).map((p) => distances.get(key(p))!),
    hasLoop: edges >= graph.size,
  }
}

// Ordinary buses retain total-length semantics. Missing geometry cannot establish a pass.
export function measurePairSkew(
  bus: SourceBus,
  circuit: AnyCircuitElement[],
  traces: Map<string, PcbTrace[]>,
) {
  const pair = bus.differential_pair
  if (!pair || bus.source_trace_ids.length !== 2) return
  const ids = [pair.positive_source_trace_id, pair.negative_source_trace_id]
  if (
    ids[0] === ids[1] ||
    !ids.every((id) => bus.source_trace_ids.includes(id))
  )
    return
  const paths = ids.map(
    (id) =>
      circuit
        .filter((e) => e.type === "source_trace")
        .find((t) => t.source_trace_id === id)?.connected_source_port_ids,
  )
  if (paths.some((p) => p?.length !== 3)) return
  const hop = "coupled_hop_index" in pair ? pair.coupled_hop_index : undefined
  if (hop === undefined) {
    const contacts = paths.flatMap((p) => p!.slice(0, 2))
    const sources = circuit.filter((e) => e.type === "source_port")
    const components = new Set(
      contacts.map(
        (id) =>
          sources.find((p) => p.source_port_id === id)?.source_component_id,
      ),
    )
    if (
      components.size !== 1 ||
      !circuit.some(
        (e) =>
          e.type === "source_component" &&
          e.ftype === "simple_connector" &&
          "standard" in e &&
          e.standard === "usb_c" &&
          components.has(e.source_component_id),
      )
    )
      return
  } else if (hop !== 1) return
  const ports = circuit.filter((e) => e.type === "pcb_port")
  const [positive, negative] = paths.map((path, i) => {
    const terminals = path!.flatMap((id) =>
      ports.filter((p) => p.source_port_id === id),
    )
    if (
      terminals.length !== 3 ||
      new Set(terminals.map(key)).size !== 3 ||
      !path!.every((id) => terminals.some((p) => p.source_port_id === id))
    )
      return
    return lengths(terminals, traces.get(ids[i]!) ?? [])
  })
  if (!positive || !negative)
    return {
      skews: [],
      warning:
        "cannot verify both orientations from connected single-layer routes",
    }
  return {
    skews: positive.lengths.map((n, i) => Math.abs(n - negative.lengths[i]!)),
    warning:
      positive.hasLoop || negative.hasLoop
        ? "copper loops allow multiple paths, skew uses the shortest paths"
        : undefined,
  }
}
