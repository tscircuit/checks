import {
  convertCircuitJsonToFlattenJs,
  type FlattenElement,
} from "@tscircuit/circuit-json-to-flattenjs"
import { doBoundsOverlap } from "@tscircuit/math-utils"
import type {
  AnyCircuitElement,
  PcbHole,
  PcbPlatedHole,
  PcbSmtPad,
} from "circuit-json"
import type { Bounds } from "lib/data-structures/SpatialIndex"
import type { CourtyardElement } from "lib/util/courtyard-to-keepout"

export type OverlappableElement =
  | PcbSmtPad
  | PcbPlatedHole
  | PcbHole
  | CourtyardElement

type ElementGeometry = {
  bounds: Bounds
  layers: Set<FlattenElement["layer"]>
  shapes: FlattenElement["shapes"]
}

const GEOMETRY_EPSILON = 1e-9

const shapesOverlap = (
  a: FlattenElement["shapes"][number],
  b: FlattenElement["shapes"][number],
) => a.distanceTo(b)[0] <= GEOMETRY_EPSILON || a.contains(b) || b.contains(a)

/** Build once per check, retaining component rotations and the physical stackup. */
export function createPcbElementOverlapChecker(
  circuitJson: AnyCircuitElement[],
) {
  const geometries = new Map<AnyCircuitElement, ElementGeometry>()
  const { elements } = convertCircuitJsonToFlattenJs(circuitJson, {
    elementTypes: [
      "pcb_smtpad",
      "pcb_plated_hole",
      "pcb_hole",
      "pcb_courtyard_rect",
      "pcb_courtyard_circle",
      "pcb_courtyard_outline",
      "pcb_courtyard_polygon",
    ],
    // Component overlap uses the entire plated-pad envelope, including its drill.
    includeDrillHoles: false,
    strict: true,
    curveTolerance: 1e-6,
  })
  for (const geometry of elements) {
    const existing = geometries.get(geometry.sourceElement)
    if (existing) {
      existing.layers.add(geometry.layer)
      continue
    }
    // Pads, holes and courtyards have the same outline on each occupied layer.
    geometries.set(geometry.sourceElement, {
      bounds: {
        minX: geometry.bounds.xmin,
        minY: geometry.bounds.ymin,
        maxX: geometry.bounds.xmax,
        maxY: geometry.bounds.ymax,
      },
      layers: new Set([geometry.layer]),
      shapes: geometry.shapes,
    })
  }

  const getBounds = (elements: OverlappableElement[]): Bounds | undefined => {
    let bounds: Bounds | undefined
    for (const element of elements) {
      const geometry = geometries.get(element)
      if (!geometry) continue
      const next = geometry.bounds
      bounds = bounds
        ? {
            minX: Math.min(bounds.minX, next.minX),
            minY: Math.min(bounds.minY, next.minY),
            maxX: Math.max(bounds.maxX, next.maxX),
            maxY: Math.max(bounds.maxY, next.maxY),
          }
        : { ...next }
    }
    return bounds
  }

  const doElementsOverlap = (
    elem1: OverlappableElement,
    elem2: OverlappableElement,
  ): boolean => {
    const first = geometries.get(elem1)
    const second = geometries.get(elem2)
    if (!first || !second || !doBoundsOverlap(first.bounds, second.bounds))
      return false

    const sharedLayer =
      first.layers.has(null) ||
      second.layers.has(null) ||
      [...first.layers].some((layer) => second.layers.has(layer))
    if (!sharedLayer) return false

    return first.shapes.some((a) =>
      second.shapes.some((b) => shapesOverlap(a, b)),
    )
  }

  return { getBounds, doElementsOverlap }
}

/** Convenience entry point for one pair; batch callers reuse one checker. */
export function doPcbElementsOverlap(
  elem1: OverlappableElement,
  elem2: OverlappableElement,
  circuitJson: AnyCircuitElement[] = [elem1, elem2],
): boolean {
  return createPcbElementOverlapChecker(circuitJson).doElementsOverlap(
    elem1,
    elem2,
  )
}
