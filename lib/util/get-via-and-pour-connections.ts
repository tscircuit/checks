import type { Polygon } from "@flatten-js/core"
import { all_layers, type AnyCircuitElement, type PcbVia } from "circuit-json"
import {
  circlePolygon,
  getPlatedHolePolygon,
  getPourPolygon,
  getSmtPadPolygon,
  getViaPolygon,
  getTraceSegmentPolygon,
} from "@tscircuit/circuit-json-util"
import type { Point } from "@tscircuit/math-utils"
import Flatbush from "flatbush"
import { getTraceCopperSegment } from "./get-trace-copper-segment"
import { createCopperPolygonContactTester } from "../copper-pour-connectivity/create-copper-polygon-contact-tester"

type Conductor = {
  id: string
  layers: string[]
  geometry: { polygon: Polygon } | { start: Point; end: Point; width: number }
  box: { xmin: number; ymin: number; xmax: number; ymax: number }
  kind: "via" | "pour" | "plated_port" | "smt_port" | "wire"
  via?: PcbVia
}

/** Add physical barrel/pour edges in board-world mm. Logical net membership
 * never joins copper; holes in pours and the emitted via layer span are retained.
 * Wire/wire intersections remain handled by the existing trace index.
 * Plated ports attach only through direct trace/annulus contact, bridging their
 * declared layers. Pour-only pad connections stay in the dedicated checks so
 * an isolated pour and its trace stub cannot satisfy a named-net port.
 */
export function getViaAndPourConnections(
  circuit: AnyCircuitElement[],
): string[][] {
  if (
    !circuit.some(
      (e) =>
        e.type === "pcb_via" ||
        e.type === "pcb_plated_hole" ||
        e.type === "pcb_copper_pour" ||
        (e.type === "pcb_trace" && e.route.some((p) => p.route_type === "via")),
    )
  )
    return []
  const conductors: Conductor[] = []
  const connections: string[][] = []
  const scale = 1e6
  const tolerance = 1e-7 * scale
  const touches = createCopperPolygonContactTester(tolerance)
  const add = (
    id: string,
    layers: string[],
    polygon: Polygon,
    kind: Conductor["kind"] = "wire",
    via?: PcbVia,
  ) => {
    if (!polygon.isEmpty()) {
      const scaledPolygon = polygon.scale(scale, scale)
      conductors.push({
        id,
        layers,
        geometry: { polygon: scaledPolygon },
        box: scaledPolygon.box,
        kind,
        via,
      })
    }
  }
  const polygonCache = new Map<Conductor, Polygon>()
  const getPolygon = (conductor: Conductor): Polygon => {
    if ("polygon" in conductor.geometry) return conductor.geometry.polygon
    let polygon = polygonCache.get(conductor)
    if (!polygon) {
      const { start, end, width } = conductor.geometry
      polygon = getTraceSegmentPolygon(start, end, width).scale(scale, scale)
      polygonCache.set(conductor, polygon)
    }
    return polygon
  }
  const vias = circuit.filter((e) => e.type === "pcb_via")
  const components = new Map(
    circuit
      .filter((e) => e.type === "pcb_component")
      .map((e) => [e.pcb_component_id, e]),
  )
  const board = circuit.find((e) => e.type === "pcb_board")
  const stack = [
    "top",
    ...all_layers
      .filter((l) => l.startsWith("inner"))
      .slice(0, board ? Math.max(0, board.num_layers - 2) : undefined),
    ...(board?.num_layers === 1 ? [] : ["bottom"]),
  ]
  for (const copper of circuit) {
    if (copper.type === "pcb_via") {
      add(
        copper.pcb_via_id,
        copper.layers,
        circlePolygon(copper, copper.outer_diameter / 2),
        "via",
        copper,
      )
      if (copper.pcb_trace_id)
        connections.push([copper.pcb_via_id, copper.pcb_trace_id])
    } else if (copper.type === "pcb_smtpad" && copper.pcb_port_id) {
      add(
        copper.pcb_port_id,
        [copper.layer],
        getSmtPadPolygon(copper),
        "smt_port",
      )
    } else if (copper.type === "pcb_plated_hole") {
      if (!copper.pcb_port_id) continue
      // Centered offsets can be omitted or explicitly undefined in memory.
      const pad = {
        ...copper,
        hole_offset_x:
          "hole_offset_x" in copper ? (copper.hole_offset_x ?? 0) : 0,
        hole_offset_y:
          "hole_offset_y" in copper ? (copper.hole_offset_y ?? 0) : 0,
      }
      add(
        copper.pcb_port_id,
        copper.layers,
        getPlatedHolePolygon(
          pad,
          copper.pcb_component_id
            ? components.get(copper.pcb_component_id)?.rotation
            : 0,
        ),
        "plated_port",
      )
    } else if (copper.type === "pcb_copper_pour") {
      add(
        copper.pcb_copper_pour_id,
        [copper.layer],
        getPourPolygon(copper),
        "pour",
      )
    } else if (copper.type === "pcb_trace") {
      if (copper.route_thickness_mode === "interpolated") continue
      for (let i = 0; i < copper.route.length; i++) {
        const a = copper.route[i],
          b = copper.route[i + 1]
        if (a.route_type !== "via") {
          if (!b || b.route_type === "via") continue
          if (
            a.route_type === "wire" &&
            b.route_type === "wire" &&
            a.layer !== b.layer
          )
            continue
          const segment = getTraceCopperSegment(a, b)
          if (!segment) continue
          const { start, end, wire } = segment
          if (start.x === end.x && start.y === end.y) continue
          const { layer, width } = wire
          if (width > 0) {
            const radius = width / 2
            conductors.push({
              id: copper.pcb_trace_id,
              layers: [layer],
              geometry: { start, end, width },
              box: {
                xmin: (Math.min(start.x, end.x) - radius) * scale,
                ymin: (Math.min(start.y, end.y) - radius) * scale,
                xmax: (Math.max(start.x, end.x) + radius) * scale,
                ymax: (Math.max(start.y, end.y) + radius) * scale,
              },
              kind: "wire",
            })
          } else {
            add(
              copper.pcb_trace_id,
              [layer],
              getTraceSegmentPolygon(start, end, width),
            )
          }
        } else {
          // A materialized via is authoritative (especially for blind/buried spans).
          if (
            vias.some(
              (v) =>
                v.pcb_trace_id === copper.pcb_trace_id &&
                Math.hypot(v.x - a.x, v.y - a.y) < 1e-9,
            )
          )
            continue
          const from = stack.indexOf(a.from_layer),
            to = stack.indexOf(a.to_layer)
          if (from < 0 || to < 0 || !a.outer_diameter) continue
          const via = {
            type: "pcb_via",
            pcb_via_id: `${copper.pcb_trace_id}_via_${i}`,
            x: a.x,
            y: a.y,
            outer_diameter: a.outer_diameter,
            hole_diameter: a.hole_diameter ?? 0,
            layers: stack.slice(Math.min(from, to), Math.max(from, to) + 1),
          } as PcbVia
          add(
            copper.pcb_trace_id,
            via.layers,
            circlePolygon(via, via.outer_diameter / 2),
            "via",
            via,
          )
        }
      }
    }
  }
  if (!conductors.length) return connections
  const index = new Flatbush(conductors.length)
  for (const { box: b } of conductors) {
    index.add(b.xmin, b.ymin, b.xmax, b.ymax)
  }
  index.finish()
  for (const [i, a] of conductors.entries()) {
    if (a.kind === "wire" || a.kind === "smt_port") continue
    let annulus: Polygon | undefined
    const box = a.box
    for (const j of index.search(
      box.xmin - tolerance,
      box.ymin - tolerance,
      box.xmax + tolerance,
      box.ymax + tolerance,
    )) {
      const b = conductors[j]
      if (
        (a.kind === "plated_port" && b.kind !== "wire") ||
        b.kind === "plated_port" ||
        (b.kind === "smt_port" && a.kind !== "via") ||
        i === j ||
        a.id === b.id ||
        ((b.kind === "via" || b.kind === "pour") && j < i) ||
        !a.layers.some((l) => b.layers.includes(l))
      )
        continue
      // A pad must touch the annulus on its own layer. Copper entirely
      // inside the drill cannot establish this connection.
      if (b.kind === "smt_port" && a.via && a.via.hole_diameter > 0) {
        annulus ??= getViaPolygon(
          a.via,
          a.via.outer_diameter,
          a.via.hole_diameter,
        ).scale(scale, scale)
        if (touches(annulus, getPolygon(b))) connections.push([a.id, b.id])
      } else if (touches(getPolygon(a), getPolygon(b))) {
        connections.push([a.id, b.id])
      }
    }
  }
  return connections
}
