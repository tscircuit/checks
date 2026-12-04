import { expect, test } from "bun:test"
import { checkPcbComponentCourtyardSize } from "../../../lib/check-pcb-component-courtyard-size"
import { component, courtyard } from "./fixtures"

test("supports circular and pill courtyards through shared exact geometry", () => {
  const smallBody = {
    ...component,
    body_outline: [
      { x: -0.5, y: -0.5 },
      { x: 0.5, y: -0.5 },
      { x: 0.5, y: 0.5 },
      { x: -0.5, y: 0.5 },
    ],
  }
  expect(
    checkPcbComponentCourtyardSize([
      smallBody,
      {
        type: "pcb_courtyard_circle",
        pcb_courtyard_circle_id: "circle",
        pcb_component_id: component.pcb_component_id,
        layer: "bottom",
        center: { x: 0, y: 0 },
        radius: Math.SQRT1_2,
      },
    ]),
  ).toEqual([])
  expect(
    checkPcbComponentCourtyardSize([
      smallBody,
      {
        type: "pcb_courtyard_pill",
        pcb_courtyard_pill_id: "pill",
        pcb_component_id: component.pcb_component_id,
        layer: "bottom",
        center: { x: 0, y: 0 },
        width: 4,
        height: 2,
        radius: 1,
      },
    ]),
  ).toEqual([])
  expect(
    checkPcbComponentCourtyardSize([
      smallBody,
      {
        ...courtyard,
        width: 2,
        height: 1,
        ccw_rotation: 45,
      },
    ]),
  ).toHaveLength(1)
})
