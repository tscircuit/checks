import { expect, test } from "bun:test"
import { checkPcbComponentCourtyardSize } from "../../../lib/check-pcb-component-courtyard-size"
import { bodyOutline, component, courtyard } from "./fixtures"

test("accepts boundary contact in either polygon winding", () => {
  const touching = { ...courtyard, width: 4.5, height: 3 }
  expect(checkPcbComponentCourtyardSize([component, touching])).toEqual([])
  expect(
    checkPcbComponentCourtyardSize([
      { ...component, body_outline: [...bodyOutline].reverse() },
      touching,
    ]),
  ).toEqual([])
  expect(
    checkPcbComponentCourtyardSize([
      component,
      {
        type: "pcb_courtyard_outline",
        pcb_courtyard_outline_id: "reversed",
        pcb_component_id: component.pcb_component_id,
        layer: "bottom",
        outline: [...bodyOutline].reverse(),
      },
    ]),
  ).toEqual([])
})
