import { expect, test } from "bun:test"
import { checkPcbComponentCourtyardSize } from "../../../lib/check-pcb-component-courtyard-size"
import { component, courtyard } from "./fixtures"

test("does not use another component's or the opposite side's courtyard", () => {
  const wrongOwner = {
    ...courtyard,
    pcb_component_id: "another_part",
    width: 100,
    height: 100,
  }
  const warnings = checkPcbComponentCourtyardSize([
    component,
    { ...courtyard, layer: "top" },
    wrongOwner,
  ])
  expect(warnings).toHaveLength(1)
  expect(warnings[0].outside_area_mm2).toBeCloseTo(13.5)
})
