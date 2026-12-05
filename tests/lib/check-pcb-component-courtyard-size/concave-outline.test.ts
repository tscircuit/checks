import { expect, test } from "bun:test"
import type { AnyCircuitElement } from "circuit-json"
import { checkPcbComponentCourtyardSize } from "../../../lib/check-pcb-component-courtyard-size"
import { component, courtyard } from "./fixtures"

test("checks the body against actual concave geometry, not just its vertices", () => {
  const notched: AnyCircuitElement = {
    type: "pcb_courtyard_outline",
    pcb_courtyard_outline_id: "notched",
    pcb_component_id: component.pcb_component_id,
    layer: "bottom",
    outline: [
      { x: -3, y: -2 },
      { x: 3, y: -2 },
      { x: 3, y: 2 },
      { x: 0.2, y: 2 },
      { x: 0.2, y: 0 },
      { x: -0.2, y: 0 },
      { x: -0.2, y: 2 },
      { x: -3, y: 2 },
    ],
  }
  const warnings = checkPcbComponentCourtyardSize([component, notched])
  expect(warnings).toHaveLength(1)
  expect(warnings[0].outside_area_mm2).toBeCloseTo(0.6, 6)
})
