import {
  BooleanOperations,
  ORIENTATION,
  Point,
  Polygon,
} from "@flatten-js/core"
import { convertCircuitJsonToFlattenJs } from "@tscircuit/circuit-json-to-flattenjs"
import type {
  AnyCircuitElement,
  PcbComponentCourtyardSizeWarning,
} from "circuit-json"
import { getReadableNameForComponent } from "./util/get-readable-names"

// Absorb floating-point noise at coincident edges, not assembly clearance.
const OUTSIDE_BODY_AREA_TOLERANCE_MM2 = 1e-6

/**
 * Check declared physical body envelopes against the union of their owner's
 * same-side courtyards. All geometry is already placed in right-handed
 * board-world mm (+X right, +Y top, +Z above); no extra bottom-view mirror.
 * Body dimensions must come from manufacturer/library data, never pad bounds.
 * Missing bodies are unknown, not validated; missing courtyards have their own
 * diagnostic. This does not prescribe IPC assembly margins.
 */
export function checkPcbComponentCourtyardSize(
  circuitJson: AnyCircuitElement[],
): PcbComponentCourtyardSizeWarning[] {
  if (
    !circuitJson.some(
      (element) =>
        element.type === "pcb_component" &&
        !element.do_not_place &&
        element.body_outline,
    )
  )
    return []

  const courtyards = convertCircuitJsonToFlattenJs(circuitJson, {
    roles: ["courtyard"],
  }).elements
  const warnings: PcbComponentCourtyardSizeWarning[] = []

  for (const component of circuitJson) {
    if (
      component.type !== "pcb_component" ||
      component.do_not_place ||
      !component.body_outline
    )
      continue

    const bodyCourtyards = courtyards.filter(
      ({ sourceElement }) =>
        "pcb_component_id" in sourceElement &&
        sourceElement.pcb_component_id === component.pcb_component_id,
    )
    if (!bodyCourtyards.length) continue

    let outsideBody = new Polygon(
      component.body_outline.map(({ x, y }) => new Point(x, y)),
    )
    const name = getReadableNameForComponent(
      circuitJson,
      component.pcb_component_id,
    )
    if (!outsideBody.isValid() || outsideBody.area() === 0) {
      throw new Error(
        `${name} has an invalid physical body outline. Supply a non-intersecting polygon with nonzero area.`,
      )
    }
    // A bottom-side reflection reverses winding without changing the body.
    if (outsideBody.orientation() === ORIENTATION.CW) outsideBody.reverse()
    for (const courtyard of bodyCourtyards) {
      if (courtyard.layer !== component.layer) continue
      for (const shape of courtyard.shapes) {
        const courtyardShape =
          shape.orientation() === ORIENTATION.CW
            ? shape.clone().reverse()
            : shape
        outsideBody = BooleanOperations.subtract(outsideBody, courtyardShape)
      }
    }
    const outsideArea = outsideBody.area()
    if (outsideArea <= OUTSIDE_BODY_AREA_TOLERANCE_MM2) continue

    warnings.push({
      type: "pcb_component_courtyard_size_warning",
      pcb_component_courtyard_size_warning_id: `pcb_component_courtyard_size_warning_${component.pcb_component_id}`,
      warning_type: "pcb_component_courtyard_size_warning",
      pcb_component_id: component.pcb_component_id,
      source_component_id: component.source_component_id,
      subcircuit_id: component.subcircuit_id,
      outside_area_mm2: outsideArea,
      message: `${name}'s physical body extends outside its ${component.layer} courtyard (${outsideArea.toPrecision(3)} mm² uncovered). Enlarge the courtyard to contain the full body envelope.`,
    })
  }
  return warnings
}
