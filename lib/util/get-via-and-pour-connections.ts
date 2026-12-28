import type { Polygon } from "@flatten-js/core"
import {
  all_layers,
  type AnyCircuitElement,
  type PcbVia,
  type PcbTraceRoutePoint,
} from "circuit-json"
import {
  circlePolygon,
  getPlatedHolePolygon,
  getPourPolygon,
  getSmtPadPolygon,
  getViaPolygon,
  getTraceSegmentPolygon,
} from "@tscircuit/circuit-json-util"
import Flatbush from "flatbush"
import { createCopperPolygonContactTester } from "../copper-pour-connectivity/create-copper-polygon-contact-tester"

type Conductor = {
  id: string
  layers: string[]
  geometry:
    | { polygon: Polygon }
    | {
        start: Extract<PcbTraceRoutePoint, { route_type: "wire" }>
        end: Extract<PcbTraceRoutePoint, { route_type: "wire" }>
      }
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
  return getCopperConnections(circuit, "via-and-pour")
}

/** The physical pass receives single-layer runs with distinct IDs. Only
 * shared copper can join those runs, even when their parent trace is the same.
 */
export function getPhysicalCopperConnections(circuit: AnyCircuitElement[]) {
  return getCopperConnections(circuit, "physical")
}

function getCopperConnections(
  circuit: AnyCircuitElement[],
  mode: "via-and-pour" | "physical",
): string[][] {
  const physical = mode === "physical"
  if (
    !physical &&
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
      const { start, end } = conductor.geometry
      polygon = getTraceSegmentPolygon(start, end, start.width).scale(
        scale,
        scale,
      )
      polygonCache.set(conductor, polygon)
    }
    return polygon
  }
  const vias = circuit.filter((e) => e.type === "pcb_via")
  const viaPolygon = (via: PcbVia) =>
    physical && via.hole_diameter > 0
      ? getViaPolygon(via, via.outer_diameter, via.hole_diameter)
      : circlePolygon(via, via.outer_diameter / 2)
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
      add(copper.pcb_via_id, copper.layers, viaPolygon(copper), "via", copper)
      if (!physical && copper.pcb_trace_id)
        connections.push([copper.pcb_via_id, copper.pcb_trace_id])
    } else if (
      copper.type === "pcb_smtpad" &&
      (physical || copper.pcb_port_id)
    ) {
      add(
        physical ? copper.pcb_smtpad_id : copper.pcb_port_id!,
        [copper.layer],
        getSmtPadPolygon(copper),
        "smt_port",
      )
    } else if (copper.type === "pcb_plated_hole") {
      if (!physical && !copper.pcb_port_id) continue
      // Centered offsets can be omitted or explicitly undefined in memory.
      const pad = {
        ...copper,
        hole_offset_x:
          "hole_offset_x" in copper ? (copper.hole_offset_x ?? 0) : 0,
        hole_offset_y:
          "hole_offset_y" in copper ? (copper.hole_offset_y ?? 0) : 0,
      }
      // Imported rectangular pads can also carry redundant pill bounds.
      // The polygon helper dispatches on outer_width before reading shape.
      if ("rect_pad_width" in pad && "rect_pad_height" in pad) {
        Reflect.deleteProperty(pad, "outer_width")
        Reflect.deleteProperty(pad, "outer_height")
      }
      add(
        physical ? copper.pcb_plated_hole_id : copper.pcb_port_id!,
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
        if (
          a.route_type === "wire" &&
          b?.route_type === "wire" &&
          a.layer === b.layer &&
          (a.x !== b.x || a.y !== b.y)
        ) {
          if (a.width > 0) {
            const radius = a.width / 2
            conductors.push({
              id: copper.pcb_trace_id,
              layers: [a.layer],
              geometry: { start: a, end: b },
              box: {
                xmin: (Math.min(a.x, b.x) - radius) * scale,
                ymin: (Math.min(a.y, b.y) - radius) * scale,
                xmax: (Math.max(a.x, b.x) + radius) * scale,
                ymax: (Math.max(a.y, b.y) + radius) * scale,
              },
              kind: "wire",
            })
          } else {
            add(
              copper.pcb_trace_id,
              [a.layer],
              getTraceSegmentPolygon(a, b, a.width),
            )
          }
        } else if (a.route_type === "via") {
          // A materialized via is authoritative (especially for blind/buried spans).
          if (
            vias.some(
              (v) =>
                (physical || v.pcb_trace_id === copper.pcb_trace_id) &&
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
            physical ? via.pcb_via_id : copper.pcb_trace_id,
            via.layers,
            viaPolygon(via),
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
    if (!physical && (a.kind === "wire" || a.kind === "smt_port")) continue
    let annulus: Polygon | undefined
    const box = a.box
    for (const j of index.search(
      box.xmin - tolerance,
      box.ymin - tolerance,
      box.xmax + tolerance,
      box.ymax + tolerance,
    )) {
      const b = conductors[j]
      if (physical) {
        if (
          j > i &&
          a.id !== b.id &&
          a.layers.some((layer) => b.layers.includes(layer)) &&
          touches(getPolygon(a), getPolygon(b))
        )
          connections.push([a.id, b.id])
        continue
      }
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
